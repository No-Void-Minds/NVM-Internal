package task

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"nvm-internal/internal/apperr"
	"nvm-internal/internal/audit"
	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/notify"
)

// Revisi 7: Manajer memilih PIC task, lalu PIC mana pun boleh menyusun sub task dan menugaskannya ke
// PIC task yang lain (mis. supervisor membagi pekerjaan ke timnya). Satu sub task satu PIC, dan yang
// mencentang adalah PIC sub task itu. Sub task yang belum ditugaskan boleh dicentang PIC task mana pun.

// ErrSubtaskLocked dipakai saat sub task tidak boleh diubah karena bukan urusan pelaku.
var ErrSubtaskLocked = forbidden("Sub task ini urusan orang lain. Yang bisa mengubahnya: pembuatnya, PIC-nya, PIC task, dan Manajer.")

// subtaskWindow: menambah dan mengubah sub task hanya saat task masih disiapkan atau sedang dikerjakan.
// Ditutup mulai Ready supaya pekerjaan tidak bertambah saat Manajer sedang mereview, dan supaya syarat
// "semua sub task tercentang" tidak bisa digoyang setelah task lolos ke Ready.
func SubtaskWindowOpen(status Status) bool {
	return status == Requested || status == OnProgress
}

// lockForSubtask mengunci task dan memastikan pelaku boleh menyentuh sub task-nya sama sekali:
// Manajer, Staf yang menjadi PIC task, atau sejak revisi 11 orang luar yang ditugaskan di sub task itu
// sendiri (subtaskID 0 berarti menambah sub task baru, dan itu tetap hanya untuk PIC task dan Manajer).
// denied adalah galat penolakan yang sesuai aksi pemanggil (menambah, mengubah, menghapus).
func lockForSubtask(ctx context.Context, q *sqlc.Queries, actor Actor, taskID string, subtaskID int64, denied error) (sqlc.GetTaskForUpdateRow, error) {
	cur, err := q.GetTaskForUpdate(ctx, taskID)
	if errors.Is(err, pgx.ErrNoRows) {
		return cur, ErrNotFound
	}
	if err != nil {
		return cur, err
	}
	ok, err := canContribute(ctx, q, actor, taskID)
	if err != nil {
		return cur, err
	}
	if !ok && subtaskID != 0 {
		ok, err = q.IsSubtaskAssignee(ctx, sqlc.IsSubtaskAssigneeParams{SubtaskID: subtaskID, UserID: actor.ID})
		if err != nil {
			return cur, err
		}
	}
	if !ok {
		return cur, denied
	}
	if !SubtaskWindowOpen(Status(cur.Status)) {
		return cur, apperr.Invalid("Sub task hanya bisa diubah saat task berstatus Requested atau On Progress.")
	}
	return cur, nil
}

// setSubtaskPIC memasang atau melepas PIC sub task. Sejak revisi 11 kandidatnya tidak lagi dibatasi PIC
// task, karena pekerjaan sering dititipkan ke orang divisi lain. Revisi 13 membatalkan revisi 12, jadi
// aturannya kembali sama dengan PIC task (GetEligiblePICs): akun aktif berperan Staf atau Manajer.
// Dipanggil hanya saat PIC berubah, jadi PIC lama yang akunnya sudah nonaktif tetap bertahan.
func setSubtaskPIC(ctx context.Context, q *sqlc.Queries, actor Actor, taskID string, subtaskID int64, picID int64) error {
	// Form mengirim lagi PIC pinjaman yang masih menunggu: tidak ada yang berubah.
	if pending, err := q.PendingSubtaskBorrow(ctx, pgtype.Int8{Int64: subtaskID, Valid: true}); err == nil && pending == picID {
		return nil
	} else if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	var pic sqlc.GetEligiblePICsRow
	if picID != 0 {
		rows, err := q.GetEligiblePICs(ctx, []int64{picID})
		if err != nil {
			return err
		}
		if len(rows) == 0 {
			return apperr.Invalid("Sub task hanya bisa ditugaskan ke akun Staf, SPV, atau Manajer yang aktif.")
		}
		pic = rows[0]
	}
	if err := q.WithdrawSubtaskBorrows(ctx, sqlc.WithdrawSubtaskBorrowsParams{SubtaskID: pgtype.Int8{Int64: subtaskID, Valid: true}, Keep: picID}); err != nil {
		return err
	}
	if err := q.ClearSubtaskAssignees(ctx, subtaskID); err != nil {
		return err
	}
	if picID == 0 {
		return nil
	}
	division, err := q.GetTaskDivision(ctx, taskID)
	if err != nil {
		return err
	}
	// Revisi 68 P4: penerima dari divisi lain menunggu persetujuan Manajer divisinya.
	active, err := placePIC(ctx, q, actor, taskID, subtaskID, pic, division)
	if err != nil || !active {
		return err
	}
	if err := q.AddSubtaskAssignee(ctx, sqlc.AddSubtaskAssigneeParams{
		SubtaskID: subtaskID, UserID: picID, AssignedBy: actor.ID,
	}); err != nil {
		return err
	}
	return notify.Send(ctx, q, notify.Event{
		Kind: notify.PICSubtask, TaskID: taskID, SubtaskID: subtaskID, ActorID: actor.ID, To: []int64{picID},
	})
}

// AddSubtask menambah satu sub task di urutan paling bawah. picID 0 berarti belum ditugaskan.
// SubtaskFields adalah isi sub task yang bisa ditulis pengguna. Dikumpulkan dalam satu struct supaya
// menambah kolom baru tidak memanjangkan daftar parameter di setiap lapisan.
type SubtaskFields struct {
	Title       string
	Description string
	// Reference diisi yang menugaskan (acuan kerja), Deliverable diisi yang mengerjakan (hasilnya).
	Reference   string
	Deliverable string
	PICID       int64
	// DueDate berbentuk YYYY-MM-DD, kosong berarti tanpa tenggat (revisi 16).
	DueDate string
	// ResultNote: catatan hasil dari yang mengerjakan (revisi 18). nil berarti tidak dikirim, jadi isi lama
	// dipertahankan; klien lama dan form Ubah sub task tidak mengirimnya dan tidak boleh menghapusnya.
	ResultNote *string
}

type cleanSubtaskFields struct {
	title       string
	description string
	reference   string
	deliverable string
	due         pgtype.Date
	resultNote  *pgtype.Text
}

func cleanFieldsOf(in SubtaskFields) (cleanSubtaskFields, error) {
	var out cleanSubtaskFields
	var err error
	if out.title, err = cleanSubtaskTitle(in.Title, "ini"); err != nil {
		return out, err
	}
	if out.description, err = cleanSubtaskDesc(in.Description); err != nil {
		return out, err
	}
	// Aturan tautannya sama dengan deliverable task: hanya http dan https (NFR-SEC-06).
	ref, err := cleanURL(in.Reference)
	if err != nil {
		return out, err
	}
	del, err := cleanURL(in.Deliverable)
	if err != nil {
		return out, err
	}
	out.reference, out.deliverable = ref.String, del.String
	if out.due, err = parseDate(in.DueDate, "Deadline sub task"); err != nil {
		return out, err
	}
	if in.ResultNote != nil {
		note, err := cleanResultNote(*in.ResultNote)
		if err != nil {
			return out, err
		}
		out.resultNote = &note
	}
	return out, nil
}

const maxResultNote = 2000

// cleanResultNote membuang spasi di tepi dan menyimpan isian kosong sebagai NULL (revisi 18).
func cleanResultNote(v string) (pgtype.Text, error) {
	v = strings.TrimSpace(v)
	if utf8.RuneCountInString(v) > maxResultNote {
		return pgtype.Text{}, apperr.Invalid(fmt.Sprintf("Catatan hasil maksimal %d karakter.", maxResultNote))
	}
	return pgtype.Text{String: v, Valid: v != ""}, nil
}

func (s *Service) AddSubtask(ctx context.Context, actor Actor, taskID string, in SubtaskFields) (int64, error) {
	f, err := cleanFieldsOf(in)
	if err != nil {
		return 0, err
	}
	var id int64
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		cur, err := lockForSubtask(ctx, q, actor, taskID, 0, errAddSubtaskForbidden)
		if err != nil {
			return err
		}
		if err := checkSubtaskDue(f.due, cur.DueDate); err != nil {
			return err
		}
		slot, err := q.SubtaskSlot(ctx, taskID)
		if err != nil {
			return err
		}
		if int(slot.Total) >= maxSubtasks {
			return apperr.Invalid("Satu task paling banyak punya 50 sub task.")
		}
		id, err = q.CreateSubtask(ctx, sqlc.CreateSubtaskParams{
			TaskID: taskID, Title: f.title, Description: f.description,
			ReferenceUrl: f.reference, DeliverableUrl: f.deliverable,
			Position: slot.NextPosition, CreatedBy: userRef(actor.ID), DueDate: f.due,
		})
		if err != nil {
			return err
		}
		// Klien lama yang mengirim tautan hasil saat menambah sub task: tautannya jadi item pertama daftar (revisi 76).
		if f.deliverable != "" {
			if _, err := q.AddSubtaskResultLink(ctx, sqlc.AddSubtaskResultLinkParams{SubtaskID: id, Url: f.deliverable, CreatedBy: userRef(actor.ID)}); err != nil {
				return err
			}
		}
		if err := setSubtaskPIC(ctx, q, actor, taskID, id, in.PICID); err != nil {
			return err
		}
		// Versi task ikut naik supaya form Manajer yang sudah terbuka tidak menyimpan daftar sub task
		// yang basi, karena daftar dari form menggantikan daftar lama secara utuh.
		if _, err := q.BumpTaskVersion(ctx, taskID); err != nil {
			return err
		}
		if err := audit.Change(ctx, q, actor.auditActor(), "subtask_added", "task", taskID, nil,
			map[string]any{"id": id, "title": f.title, "pic_id": in.PICID, "due_date": dateValue(f.due)}); err != nil {
			return err
		}
		return syncTemplateSubtasks(ctx, q, actor, taskID)
	})
	return id, err
}

// editableSubtask memastikan sub task ada di task ini dan boleh diubah pelaku: Manajer, yang membuatnya,
// PIC yang ditugaskan mengerjakannya, atau Staf PIC task (revisi 32: PIC yang menyusun sub task, keputusan
// revisi 6, termasuk sub task templat yang tercatat dibuat pembuat seri).
func editableSubtask(ctx context.Context, q *sqlc.Queries, actor Actor, taskID string, subtaskID int64) (sqlc.GetSubtaskRow, error) {
	st, err := q.GetSubtask(ctx, sqlc.GetSubtaskParams{ID: subtaskID, TaskID: taskID})
	if errors.Is(err, pgx.ErrNoRows) {
		return st, ErrSubtaskNotFound
	}
	if err != nil {
		return st, err
	}
	a, _, err := onTask(ctx, q, actor, taskID)
	if err != nil {
		return st, err
	}
	if isManager(a) || (a.Role != RoleAdmin && st.CreatedBy.Int64 == actor.ID) {
		return st, nil
	}
	pic, err := q.IsSubtaskAssignee(ctx, sqlc.IsSubtaskAssigneeParams{SubtaskID: subtaskID, UserID: actor.ID})
	if err != nil {
		return st, err
	}
	if !pic && a.Role == RoleStaff {
		if pic, err = q.IsTaskAssignee(ctx, sqlc.IsTaskAssigneeParams{TaskID: taskID, UserID: actor.ID}); err != nil {
			return st, err
		}
	}
	if !pic {
		return st, ErrSubtaskLocked
	}
	return st, nil
}

// UpdateSubtask mengubah nama, deskripsi, dan PIC sub task tanpa menggeser urutannya.
// picID 0 melepas PIC-nya.
func (s *Service) UpdateSubtask(ctx context.Context, actor Actor, taskID string, subtaskID int64, in SubtaskFields) error {
	f, err := cleanFieldsOf(in)
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		cur, err := lockForSubtask(ctx, q, actor, taskID, subtaskID, subtaskForbidden("mengubah"))
		if err != nil {
			return err
		}
		st, err := editableSubtask(ctx, q, actor, taskID, subtaskID)
		if err != nil {
			return err
		}
		// Hanya dicek bila tenggatnya diubah: sub task yang terlanjur melewati tenggat task (karena tenggat task
		// dimajukan) tetap bisa diganti namanya tanpa dipaksa memperbaiki tenggatnya dulu.
		sameDue := dateValue(st.DueDate) == dateValue(f.due)
		if !sameDue {
			if err := checkSubtaskDue(f.due, cur.DueDate); err != nil {
				return err
			}
		}
		oldPIC, err := q.ListSubtaskAssignees(ctx, []int64{subtaskID})
		if err != nil {
			return err
		}
		var oldPICID int64
		if len(oldPIC) > 0 {
			oldPICID = oldPIC[0].ID
		}
		note := st.ResultNote
		if f.resultNote != nil {
			note = *f.resultNote
		}
		// Revisi 76: tautan hasil diatur lewat AddSubtaskResultLink dan RemoveSubtaskResultLink. deliverable_url dari
		// klien diabaikan, supaya form yang masih mengirim isi lama tidak menimpa tautan pertama daftar.
		sameText := st.Title == f.title && st.Description == f.description &&
			st.ReferenceUrl == f.reference && sameDue && note == st.ResultNote
		if sameText && oldPICID == in.PICID {
			return nil
		}
		if !sameText {
			if err := q.RenameSubtask(ctx, sqlc.RenameSubtaskParams{
				ID: subtaskID, TaskID: taskID, Title: f.title, Description: f.description,
				ReferenceUrl: f.reference, DeliverableUrl: st.DeliverableUrl, DueDate: f.due, ResultNote: note,
			}); err != nil {
				return err
			}
		}
		if oldPICID != in.PICID {
			if err := setSubtaskPIC(ctx, q, actor, taskID, subtaskID, in.PICID); err != nil {
				return err
			}
		}
		if _, err := q.BumpTaskVersion(ctx, taskID); err != nil {
			return err
		}
		// Satu kejadian audit untuk nama dan PIC sekalian, supaya riwayat tidak terbelah dua
		// untuk satu kali simpan.
		if err := audit.Change(ctx, q, actor.auditActor(), "subtask_renamed", "task", taskID,
			map[string]any{"id": st.ID, "title": st.Title, "pic_id": oldPICID, "due_date": dateValue(st.DueDate),
				"result_note": textValue(st.ResultNote)},
			map[string]any{"id": st.ID, "title": f.title, "pic_id": in.PICID, "due_date": dateValue(f.due),
				"result_note": textValue(note)}); err != nil {
			return err
		}
		return syncTemplateSubtasks(ctx, q, actor, taskID)
	})
}

// DeleteSubtask menghapus satu sub task. Posisi sisanya dibiarkan berlubang; urutan hanya dibaca terurut.
func (s *Service) DeleteSubtask(ctx context.Context, actor Actor, taskID string, subtaskID int64) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		if _, err := lockForSubtask(ctx, q, actor, taskID, subtaskID, subtaskForbidden("menghapus")); err != nil {
			return err
		}
		st, err := editableSubtask(ctx, q, actor, taskID, subtaskID)
		if err != nil {
			return err
		}
		if err := q.DeleteSubtasks(ctx, sqlc.DeleteSubtasksParams{TaskID: taskID, Ids: []int64{subtaskID}}); err != nil {
			return err
		}
		if _, err := q.BumpTaskVersion(ctx, taskID); err != nil {
			return err
		}
		if err := audit.Change(ctx, q, actor.auditActor(), "subtask_removed", "task", taskID,
			map[string]any{"id": st.ID, "title": st.Title}, nil); err != nil {
			return err
		}
		return syncTemplateSubtasks(ctx, q, actor, taskID)
	})
}

// maxSubtaskResultLinks: batas tautan hasil per sub task (revisi 76), sama dengan Deliverable task.
const maxSubtaskResultLinks = 20

// ErrSubtaskResultLinkNotFound: tautan sudah dihapus orang lain, atau id-nya milik sub task lain.
var ErrSubtaskResultLinkNotFound = errors.New("tautan hasil sub task tidak ditemukan")

// AddSubtaskResultLink menambah satu tautan hasil sub task. Haknya sama dengan mengisi hasil sub task (UpdateSubtask):
// lockForSubtask lalu editableSubtask, termasuk jendela status Requested dan On Progress. Duplikat di sub task yang
// sama dan tautan ke-21 ditolak.
func (s *Service) AddSubtaskResultLink(ctx context.Context, actor Actor, taskID string, subtaskID int64, link string) (int64, error) {
	u, err := cleanURL(link)
	if err != nil {
		return 0, err
	}
	if !u.Valid {
		return 0, apperr.Invalid("Isi tautan hasil dulu.")
	}
	var linkID int64
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		if _, err := lockForSubtask(ctx, q, actor, taskID, subtaskID, subtaskForbidden("mengubah")); err != nil {
			return err
		}
		st, err := editableSubtask(ctx, q, actor, taskID, subtaskID)
		if err != nil {
			return err
		}
		// Baris task sudah dikunci lockForSubtask, jadi hitungan dan cek duplikat ini tidak bisa disalip.
		links, err := q.ListSubtaskResultLinks(ctx, []int64{subtaskID})
		if err != nil {
			return err
		}
		for _, l := range links {
			if l.Url == u.String {
				return apperr.Invalid("Tautan ini sudah ada di hasil sub task ini.")
			}
		}
		if len(links) >= maxSubtaskResultLinks {
			return apperr.Invalid(fmt.Sprintf("Satu sub task paling banyak punya %d tautan hasil. Hapus salah satu dulu.", maxSubtaskResultLinks))
		}
		if linkID, err = q.AddSubtaskResultLink(ctx, sqlc.AddSubtaskResultLinkParams{SubtaskID: subtaskID, Url: u.String, CreatedBy: userRef(actor.ID)}); err != nil {
			return err
		}
		return afterResultLink(ctx, q, actor, taskID, st, "subtask_result_link_added", nil, map[string]any{"id": st.ID, "title": st.Title, "url": u.String})
	})
	return linkID, err
}

// RemoveSubtaskResultLink menghapus satu tautan hasil dengan hak yang sama seperti menambah. Barisnya hilang
// permanen; alamatnya tetap tercatat di audit log.
func (s *Service) RemoveSubtaskResultLink(ctx context.Context, actor Actor, taskID string, subtaskID, linkID int64) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		if _, err := lockForSubtask(ctx, q, actor, taskID, subtaskID, subtaskForbidden("mengubah")); err != nil {
			return err
		}
		st, err := editableSubtask(ctx, q, actor, taskID, subtaskID)
		if err != nil {
			return err
		}
		removed, err := q.DeleteSubtaskResultLink(ctx, sqlc.DeleteSubtaskResultLinkParams{ID: linkID, SubtaskID: subtaskID})
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrSubtaskResultLinkNotFound
		}
		if err != nil {
			return err
		}
		return afterResultLink(ctx, q, actor, taskID, st, "subtask_result_link_removed", map[string]any{"id": st.ID, "title": st.Title, "url": removed}, nil)
	})
}

// afterResultLink: kolom lama disamakan dengan tautan pertama, versi task naik supaya detail yang terbuka memuat
// ulang, lalu dicatat di audit.
func afterResultLink(ctx context.Context, q *sqlc.Queries, actor Actor, taskID string, st sqlc.GetSubtaskRow, action string, before, after map[string]any) error {
	if err := q.SyncSubtaskDeliverable(ctx, st.ID); err != nil {
		return err
	}
	if _, err := q.BumpTaskVersion(ctx, taskID); err != nil {
		return err
	}
	return audit.Change(ctx, q, actor.auditActor(), action, "task", taskID, before, after)
}
