package task

import (
	"context"
	"encoding/json"
	"errors"
	"slices"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"nvm-internal/internal/apperr"
	"nvm-internal/internal/audit"
	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/notify"
)

// Jenis notifikasi PIC pinjaman (revisi 68 P4), sama dengan CHECK di migrasi 000039.
const (
	NotifBorrowRequest  = "borrow_request"
	NotifBorrowApproved = "borrow_approved"
	NotifBorrowRejected = "borrow_rejected"
)

// errDireksiPIC: task divisi direksi ditugaskan ke Manajer, yang lalu membagi sub task ke timnya (revisi 73).
var errDireksiPIC = apperr.Invalid("Task dari divisi direksi hanya untuk Manajer. Pilih Manajer sebagai PIC task.")

// errDireksiPICDivision (revisi 78 poin 7): Manajer dari divisi di luar daftar lihat divisi direksi task.
var errDireksiPICDivision = apperr.Invalid("PIC task ini hanya Manajer dari divisi yang ada di daftar lihat divisi direksinya. Atur daftarnya di Pengaturan.")

// ErrBorrowNotFound: pinjaman tidak ada, atau pelaku bukan penyetuju divisi PIC-nya.
var ErrBorrowNotFound = errors.New("task: pinjaman PIC tidak ditemukan")

// placePIC menentukan apakah PIC baru langsung aktif. PIC dari divisi task langsung aktif. PIC dari divisi lain
// menjadi pinjaman di pic_borrows: disetujui saat itu juga bila pelaku penyetuju divisi PIC itu, selain itu menunggu
// dan penyetujunya diberi tahu. Baris PIC (task_assignees, subtask_assignees) hanya ditulis untuk yang aktif.
func placePIC(ctx context.Context, q *sqlc.Queries, actor Actor, taskID string, subtaskID int64,
	p sqlc.GetEligiblePICsRow, division int64) (bool, error) {
	if p.IsService {
		return false, errServicePIC
	}
	if sameDivision(p, division) {
		return true, nil
	}
	if !p.DivisionID.Valid {
		return false, apperr.Invalid("PIC dari divisi lain harus punya divisi.")
	}
	// Revisi 73 keputusan 6 dan 78 poin 7: PIC task divisi direksi hanya Manajer dari divisi di daftar lihat divisi
	// direksi itu, langsung aktif tanpa persetujuan pinjaman. PIC sub task-nya tetap lewat pinjaman, yang langsung
	// disetujui bila pelakunya Manajer divisi PIC itu.
	if subtaskID == 0 {
		direksi, err := q.DivisionIsDireksi(ctx, division)
		if err != nil {
			return false, err
		}
		if direksi {
			if p.Role != "manager" {
				return false, errDireksiPIC
			}
			listed, err := q.DireksiViewsDivision(ctx, sqlc.DireksiViewsDivisionParams{DireksiID: division,
				DivisionID: p.DivisionID.Int64})
			if err != nil {
				return false, err
			}
			if !listed {
				return false, errDireksiPICDivision
			}
			return true, nil
		}
	}
	approvers, err := q.AccessApprovers(ctx, p.DivisionID.Int64)
	if err != nil {
		return false, err
	}
	status, decided := "pending", pgtype.Int8{}
	if slices.Contains(approvers, actor.ID) {
		status, decided = "approved", pgtype.Int8{Int64: actor.ID, Valid: true}
	}
	id, err := q.InsertBorrow(ctx, sqlc.InsertBorrowParams{
		TaskID: taskID, SubtaskID: pgtype.Int8{Int64: subtaskID, Valid: subtaskID != 0}, UserID: p.ID,
		DivisionID: p.DivisionID.Int64, RequestedBy: actor.ID, Status: status, DecidedBy: decided,
	})
	if err != nil {
		return false, err
	}
	if err := audit.Change(ctx, q, actor.auditActor(), "borrow_requested", "task", taskID, nil, map[string]any{
		"borrow_id": id, "user_id": p.ID, "division_id": p.DivisionID.Int64, "subtask_id": subtaskID, "status": status,
	}); err != nil {
		return false, err
	}
	if status == "approved" {
		return true, nil
	}
	return false, q.InsertBorrowNotifications(ctx, sqlc.InsertBorrowNotificationsParams{
		Kind: NotifBorrowRequest, BorrowID: id, UserIds: approvers, ActorID: pgtype.Int8{Int64: actor.ID, Valid: true},
	})
}

// BorrowResult: yang perlu tahu bahwa task ini berubah untuk mereka (papan realtime).
type BorrowResult struct {
	TaskID string
	UserID int64
}

// DecideBorrow menyetujui atau menolak PIC pinjaman. Penyetuju: Manajer manusia aktif divisi PIC, atau Admin bila divisi itu
// tanpa Manajer. Cukup satu. Disetujui: PIC dipasang dan diberi tahu seperti PIC biasa. Ditolak: PIC tidak dipasang,
// pembuat permintaan diberi tahu alasannya.
func (s *Service) DecideBorrow(ctx context.Context, actor Actor, id int64, approve bool, note string) (BorrowResult, error) {
	var out BorrowResult
	note = strings.TrimSpace(note)
	if !approve && note == "" {
		return out, apperr.Invalid("Isi alasan menolak.")
	}
	if utf8.RuneCountInString(note) > 300 {
		return out, apperr.Invalid("Alasan menolak maksimal 300 karakter.")
	}
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		b, err := q.GetBorrowForUpdate(ctx, id)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrBorrowNotFound
		}
		if err != nil {
			return err
		}
		approvers, err := q.AccessApprovers(ctx, b.DivisionID)
		if err != nil {
			return err
		}
		if !slices.Contains(approvers, actor.ID) {
			return ErrBorrowNotFound
		}
		out = BorrowResult{TaskID: b.TaskID, UserID: b.UserID}
		if b.Status != "pending" {
			return apperr.Invalid("Permintaan PIC ini sudah diputus atau ditarik pembuatnya.")
		}
		if b.TaskDeleted {
			return apperr.Invalid("Task ini sudah dihapus.")
		}
		if approve && (!b.UserActive || !b.UserDivisionNow.Valid || b.UserDivisionNow.Int64 != b.DivisionID) {
			return apperr.Invalid("PIC sudah pindah divisi atau nonaktif, jadi permintaan ini gugur. Tolak supaya pembuat memilih PIC lain.")
		}
		status, action, kind := "approved", "borrow_approved", NotifBorrowApproved
		if !approve {
			status, action, kind = "rejected", "borrow_rejected", NotifBorrowRejected
		}
		if err := q.DecideBorrow(ctx, sqlc.DecideBorrowParams{ID: id, Status: status,
			ActorID: pgtype.Int8{Int64: actor.ID, Valid: true}, RejectNote: pgtype.Text{String: note, Valid: !approve}}); err != nil {
			return err
		}
		if approve {
			if err := attachBorrowed(ctx, q, actor, b); err != nil {
				return err
			}
		}
		after := map[string]any{"borrow_id": id, "user_id": b.UserID, "division_id": b.DivisionID}
		if b.SubtaskID.Valid {
			after["subtask_id"] = b.SubtaskID.Int64
		}
		if !approve {
			after["note"] = note
		}
		if err := audit.Change(ctx, q, actor.auditActor(), action, "task", b.TaskID, nil, after); err != nil {
			return err
		}
		if err := q.InsertBorrowNotifications(ctx, sqlc.InsertBorrowNotificationsParams{Kind: kind, BorrowID: id,
			UserIds: []int64{b.RequestedBy}, ActorID: pgtype.Int8{Int64: actor.ID, Valid: true}}); err != nil {
			return err
		}
		// Tanda "Menunggu persetujuan" di form yang sedang terbuka ikut basi.
		_, err = q.BumpTaskVersion(ctx, b.TaskID)
		return err
	})
	return out, err
}

// attachBorrowed memasang PIC yang baru disetujui, memberi tahunya, dan memasukkannya ke templat seri bila task ini
// kemunculan terbaru seri aktif (jawaban e7: persetujuan sekali untuk seluruh seri).
func attachBorrowed(ctx context.Context, q *sqlc.Queries, actor Actor, b sqlc.GetBorrowForUpdateRow) error {
	if !b.SubtaskID.Valid {
		if err := q.AddTaskAssignee(ctx, sqlc.AddTaskAssigneeParams{TaskID: b.TaskID, UserID: b.UserID, AssignedBy: b.RequestedBy}); err != nil {
			return err
		}
		if err := notify.Send(ctx, q, notify.Event{Kind: notify.PICTask, TaskID: b.TaskID, ActorID: b.RequestedBy, To: []int64{b.UserID}}); err != nil {
			return err
		}
		return addTemplatePIC(ctx, q, actor, b.TaskID, b.UserID)
	}
	// Pinjaman yang menunggu berarti sub task belum punya PIC: mengganti PIC menarik pinjaman lebih dulu.
	if err := q.ClearSubtaskAssignees(ctx, b.SubtaskID.Int64); err != nil {
		return err
	}
	if err := q.AddSubtaskAssignee(ctx, sqlc.AddSubtaskAssigneeParams{SubtaskID: b.SubtaskID.Int64, UserID: b.UserID, AssignedBy: b.RequestedBy}); err != nil {
		return err
	}
	if err := notify.Send(ctx, q, notify.Event{Kind: notify.PICSubtask, TaskID: b.TaskID, SubtaskID: b.SubtaskID.Int64,
		ActorID: b.RequestedBy, To: []int64{b.UserID}}); err != nil {
		return err
	}
	return syncTemplateSubtasks(ctx, q, actor, b.TaskID)
}

// addTemplatePIC menambah PIC task ke templat seri aktif bila task ini kemunculan terbarunya.
func addTemplatePIC(ctx context.Context, q *sqlc.Queries, actor Actor, taskID string, userID int64) error {
	ref, err := q.GetTaskSeriesRef(ctx, taskID)
	if err != nil || !ref.SeriesID.Valid || !ref.OccurrenceDate.Valid {
		return err
	}
	cur, err := q.GetSeriesForUpdate(ctx, ref.SeriesID.Int64)
	if err != nil || !cur.Active {
		return err
	}
	latest, err := q.IsLatestOccurrence(ctx, sqlc.IsLatestOccurrenceParams{SeriesID: ref.SeriesID, OccurrenceDate: ref.OccurrenceDate})
	if err != nil || !latest.Bool {
		return err
	}
	var tmpl SeriesTemplate
	if err := json.Unmarshal(cur.Template, &tmpl); err != nil {
		return err
	}
	if slices.Contains(tmpl.PICIDs, userID) {
		return nil
	}
	before := slices.Clone(tmpl.PICIDs)
	tmpl.PICIDs = append(tmpl.PICIDs, userID)
	raw, err := json.Marshal(tmpl)
	if err != nil {
		return err
	}
	if err := q.UpdateSeries(ctx, sqlc.UpdateSeriesParams{
		ID: cur.ID, Freq: cur.Freq, SkipWeekend: cur.SkipWeekend, Weekdays: cur.Weekdays, MonthDay: cur.MonthDay,
		EndDate: cur.EndDate, Template: raw,
	}); err != nil {
		return err
	}
	return audit.Change(ctx, q, actor.auditActor(), "series_updated", "task", taskID,
		map[string]any{"series_id": cur.ID, "pic_ids": before},
		map[string]any{"series_id": cur.ID, "pic_ids": tmpl.PICIDs, "source": "borrow"})
}

// seriesBorrow: kemunculan baru seri memakai PIC pinjaman yang pernah disetujui tanpa permintaan baru. Baris
// pic_borrows disetujui ikut ditulis supaya kartu tetap tampil di papan divisi PIC.
func seriesBorrow(ctx context.Context, q *sqlc.Queries, series sqlc.TaskSeries, taskID string, subtaskID int64,
	p sqlc.GetEligiblePICsRow) error {
	if p.IsService || sameDivision(p, series.DivisionID) || !p.DivisionID.Valid {
		return nil
	}
	by, err := q.ApprovedSeriesBorrow(ctx, sqlc.ApprovedSeriesBorrowParams{SeriesID: pgtype.Int8{Int64: series.ID, Valid: true}, UserID: p.ID})
	if errors.Is(err, pgx.ErrNoRows) {
		// PIC lintas divisi dari sebelum revisi 68: tetap dipasang seperti dulu, tanpa baris pinjaman.
		return nil
	}
	if err != nil {
		return err
	}
	_, err = q.InsertBorrow(ctx, sqlc.InsertBorrowParams{
		TaskID: taskID, SubtaskID: pgtype.Int8{Int64: subtaskID, Valid: subtaskID != 0}, UserID: p.ID,
		DivisionID: p.DivisionID.Int64, RequestedBy: series.CreatedBy, Status: "approved", DecidedBy: by,
	})
	return err
}

// BorrowView satu baris "PIC dipinjam tim lain" di halaman Akses.
type BorrowView struct {
	ID           int64   `json:"id"`
	TaskID       string  `json:"task_id"`
	TaskTitle    string  `json:"task_title"`
	SubtaskTitle *string `json:"subtask_title"`
	User         idName  `json:"user"`
	Division     idName  `json:"division"`
	TaskDivision idName  `json:"task_division"`
	RequestedBy  idName  `json:"requested_by"`
	Status       string  `json:"status"`
	DecidedBy    *idName `json:"decided_by"`
	DecidedAt    *string `json:"decided_at"`
	RejectNote   *string `json:"reject_note"`
	CreatedAt    string  `json:"created_at"`
	Mine         bool    `json:"mine"`
	CanDecide    bool    `json:"can_decide"`
}

type idName struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

// ListBorrows: pinjaman yang dibuat pelaku dan pinjaman ke divisi yang ia setujui.
func (s *Service) ListBorrows(ctx context.Context, actor Actor) ([]BorrowView, error) {
	rows, err := sqlc.New(s.pool).ListBorrows(ctx, actor.ID)
	if err != nil {
		return nil, err
	}
	out := make([]BorrowView, 0, len(rows))
	for _, r := range rows {
		v := BorrowView{
			ID: r.ID, TaskID: r.TaskID, TaskTitle: r.TaskTitle, User: idName{r.UserID, r.UserName},
			Division: idName{r.DivisionID, r.DivisionName}, TaskDivision: idName{r.TaskDivisionID, r.TaskDivisionName},
			RequestedBy: idName{r.RequestedBy, r.RequestedByName}, Status: r.Status, Mine: r.Mine,
			CreatedAt: r.CreatedAt.Time.Format("2006-01-02T15:04:05Z07:00"),
		}
		v.CanDecide = r.Status == "pending" && r.Approver
		if r.SubtaskTitle.Valid {
			v.SubtaskTitle = &r.SubtaskTitle.String
		}
		if r.DecidedBy.Valid {
			v.DecidedBy = &idName{r.DecidedBy.Int64, r.DecidedByName.String}
			at := r.DecidedAt.Time.Format("2006-01-02T15:04:05Z07:00")
			v.DecidedAt = &at
		}
		if r.RejectNote.Valid {
			v.RejectNote = &r.RejectNote.String
		}
		out = append(out, v)
	}
	return out, nil
}
