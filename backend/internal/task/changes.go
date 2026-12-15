package task

import (
	"context"
	"errors"
	"fmt"
	"slices"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"nvm-internal/internal/apperr"
	"nvm-internal/internal/audit"
	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/notify"
)

// ErrLabelOutOfScope berarti Staf mencoba memasang label milik divisi lain (FR-TASK-21).
var ErrLabelOutOfScope = errors.New("label bukan untuk divisi task")

// msgLabelOtherDivision dipakai juga handler untuk ErrLabelOutOfScope, supaya pesan di form dan detail sama.
const msgLabelOtherDivision = "Label ini milik divisi lain. Pasang label divisi task ini atau label untuk semua divisi."

// MsgLabelOtherDivision untuk handler.
const MsgLabelOtherDivision = msgLabelOtherDivision

type UpdateInput struct {
	Version     int32
	Title       string
	Description string
	Urgency     string
	PICIDs      []int64
	Subtasks    []SubtaskInput
	StartDate   string
	DueDate     string
	// Schedule nil berarti klien tidak mengirim bagian Jadwal: seri tidak disentuh (revisi 19).
	Schedule *ScheduleInput
}

// lockTask mengunci baris task sampai transaksi selesai dan memastikan versi yang dibaca klien masih
// versi terbaru (optimistic locking, S3-06). Versi yang beda berarti orang lain sudah mengubahnya duluan.
func lockTask(ctx context.Context, q *sqlc.Queries, id string, version int32) (sqlc.GetTaskForUpdateRow, error) {
	t, err := q.GetTaskForUpdate(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return t, ErrNotFound
	}
	if err != nil {
		return t, err
	}
	if t.Version != version {
		return t, ErrVersionConflict
	}
	return t, nil
}

// onTask menurunkan peran pelaku terhadap task id (Actor.On) dan mengembalikan status PIC task-nya.
func onTask(ctx context.Context, q *sqlc.Queries, actor Actor, id string) (Actor, bool, error) {
	division, err := q.GetTaskDivision(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return actor, false, ErrNotFound
	}
	if err != nil {
		return actor, false, err
	}
	isPIC, err := q.IsTaskAssignee(ctx, sqlc.IsTaskAssigneeParams{TaskID: id, UserID: actor.ID})
	if err != nil {
		return actor, false, err
	}
	return actor.On(division, isPIC), isPIC, nil
}

// canContribute: pemimpin divisi task, atau PIC task. Dipakai untuk label, deliverable, dan sub task (BR-02).
func canContribute(ctx context.Context, q *sqlc.Queries, actor Actor, id string) (bool, error) {
	a, isPIC, err := onTask(ctx, q, actor, id)
	if err != nil {
		return false, err
	}
	return a.Role == RoleManager || (a.Role == RoleStaff && isPIC), nil
}

// Update mengubah atribut task, daftar PIC, dan daftar sub task sekaligus. Manajer selalu boleh; pembuat task
// boleh selama task belum Completed (revisi 58). Status tidak ikut diubah di sini (UpdateInput tidak punya status,
// dan field status di permintaan diabaikan), jadi pembuat tidak bisa melewati alur Move. Kedua daftar yang dikirim menggantikan daftar lama secara
// utuh. Divisi ikut PIC pertama sesudah perubahan.
func (s *Service) Update(ctx context.Context, actor Actor, id string, in UpdateInput) (int32, error) {
	if actor.Role != RoleManager && actor.Role != RoleStaff {
		return 0, errUpdateForbidden
	}
	f, err := cleanFields(in.Title, in.Description, in.Urgency, in.StartDate, in.DueDate, "")
	if err != nil {
		return 0, err
	}
	picIDs := uniqueIDs(in.PICIDs)
	if len(picIDs) == 0 {
		return 0, apperr.Invalid("Pilih minimal satu PIC task.")
	}
	subs, err := cleanSubtasks(in.Subtasks)
	if err != nil {
		return 0, err
	}

	version := in.Version
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		// Jadwal diterapkan sesudah isi task tertulis, di transaksi dan kunci versi yang sama, karena templat
		// seri dibaca dari task yang sudah diubah. Fungsi dalam dipakai supaya "tidak ada perubahan" pada isi
		// task tidak ikut melewati perubahan jadwal.
		if err := func() error {
			cur, err := lockTask(ctx, q, id, in.Version)
			if err != nil {
				return err
			}
			// Status dan pembuat dibaca dari baris yang sudah dikunci, bukan dari permintaan, jadi task yang
			// baru saja pindah status tidak bisa diubah pembuatnya lewat permintaan yang menyusul.
			actor = actor.On(cur.DivisionID, false)
			if actor.Role != RoleManager && !CanEditOwn(actor.Creator(cur.RequestedBy), Status(cur.Status)) {
				return errUpdateForbidden
			}
			oldPICs, err := q.ListAssigneeIDs(ctx, id)
			if err != nil {
				return err
			}
			pics, err := checkPICs(ctx, q, picIDs)
			if err != nil {
				return err
			}
			// PIC pinjaman yang masih menunggu ikut terkirim dari form; ia bukan PIC baru.
			pending, err := q.PendingBorrowIDs(ctx, id)
			if err != nil {
				return err
			}
			withdrawn, err := q.WithdrawTaskBorrows(ctx, sqlc.WithdrawTaskBorrowsParams{TaskID: id, Keep: picIDs})
			if err != nil {
				return err
			}
			oldSubs, err := loadSubtasks(ctx, q, id)
			if err != nil {
				return err
			}

			// Divisi task tetap sejak dibuat (revisi 63 O2), tidak lagi ikut PIC pertama.
			added := without(without(picIDs, oldPICs), pending)
			picChanged := len(added) > 0 || len(without(oldPICs, picIDs)) > 0 || len(withdrawn) > 0
			if picChanged {
				if removed := without(oldPICs, picIDs); len(removed) > 0 {
					if err := q.RemoveTaskAssignees(ctx, sqlc.RemoveTaskAssigneesParams{TaskID: id, UserIds: removed}); err != nil {
						return err
					}
					// Sub task yang ditugaskan ke orang yang baru dilepas ikut dilepas, supaya tidak ada
					// sub task yang menunggu orang yang sudah tidak ada di task ini (revisi 7).
					if err := q.DropSubtaskAssigneesOfUsers(ctx, sqlc.DropSubtaskAssigneesOfUsersParams{
						TaskID: id, UserIds: removed,
					}); err != nil {
						return err
					}
				}
				active, err := placeTaskPICs(ctx, q, actor, id, cur.DivisionID, added, pics)
				if err != nil {
					return err
				}
				if err := notify.Send(ctx, q, notify.Event{Kind: notify.PICTask, TaskID: id, ActorID: actor.ID, To: active}); err != nil {
					return err
				}
			}
			subChanged := subtasksChanged(oldSubs, subs)
			var newSubs []subtaskSnapshot
			if subChanged {
				if newSubs, err = syncSubtasks(ctx, q, id, actor.ID, oldSubs, subs); err != nil {
					return err
				}
			}

			before, after := map[string]any{}, map[string]any{}
			diff := func(key string, old, next any) {
				if old != next {
					before[key], after[key] = old, next
				}
			}
			diff("title", cur.Title, f.title)
			diff("description", cur.Description.String, f.description.String)
			diff("urgency", string(cur.Urgency), string(f.urgency))
			diff("start_date", dateOf(cur.StartDate), dateOf(f.startDate))
			diff("due_date", dateOf(cur.DueDate), dateOf(f.dueDate))

			if len(after) == 0 && !subChanged && !picChanged {
				return nil
			}

			version, err = q.UpdateTaskFields(ctx, sqlc.UpdateTaskFieldsParams{
				ID:          id,
				Title:       f.title,
				Description: f.description,
				Urgency:     f.urgency,
				DivisionID:  cur.DivisionID,
				StartDate:   f.startDate,
				DueDate:     f.dueDate,
			})
			if err != nil {
				return err
			}
			if len(after) > 0 {
				if err := audit.Change(ctx, q, actor.auditActor(), "task_updated", "task", id, before, after); err != nil {
					return err
				}
			}
			if picChanged {
				if err := audit.Change(ctx, q, actor.auditActor(), "task_pics_changed", "task", id,
					map[string]any{"pic_ids": oldPICs}, map[string]any{"pic_ids": picIDs}); err != nil {
					return err
				}
			}
			for _, ev := range subtaskEvents(oldSubs, newSubs) {
				if err := audit.Change(ctx, q, actor.auditActor(), ev.action, "task", id, ev.oldVal, ev.newVal); err != nil {
					return err
				}
			}
			// Urutan, nama, dan PIC sub task (PIC ikut lepas bila PIC task dilepas) juga lewat form ini. Dengan
			// centang "Pakai perubahan ini", applySchedule menulis ulang seluruh templat, jadi tidak perlu dua kali.
			if (subChanged || picChanged) && (in.Schedule == nil || !in.Schedule.ApplyToSeries) {
				return syncTemplateSubtasks(ctx, q, actor, id)
			}
			return nil
		}(); err != nil {
			return err
		}
		return s.applySchedule(ctx, q, actor, id, in.Schedule)
	})
	return version, err
}

// SetLabels mengganti label task. Label baru hanya label divisi task atau label semua divisi, untuk siapa pun
// (revisi 63 O2; sebelumnya pembatasan ini hanya untuk Staf, menurut divisi Staf); label divisi lain yang sudah
// terpasang dibiarkan.
// Label yang sudah nonaktif boleh tetap menempel, tetapi tidak bisa dipasang baru (AC-14).
func (s *Service) SetLabels(ctx context.Context, actor Actor, id string, version int32, labelIDs []int64) (int32, error) {
	desired := uniqueIDs(labelIDs)
	next := version
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		cur, err := lockTask(ctx, q, id, version)
		if err != nil {
			return err
		}
		ok, err := canContribute(ctx, q, actor, id)
		if err != nil {
			return err
		}
		if !ok {
			return errLabelsForbidden
		}

		current, err := q.ListTaskLabelScopes(ctx, id)
		if err != nil {
			return err
		}
		attached := make(map[int64]bool, len(current))
		for _, l := range current {
			attached[l.LabelID] = true
		}

		found, err := q.GetLabelsByIDs(ctx, desired)
		if err != nil {
			return err
		}
		info := make(map[int64]sqlc.GetLabelsByIDsRow, len(found))
		for _, l := range found {
			info[l.ID] = l
		}
		inScope := func(division pgtype.Int8) bool {
			return !division.Valid || division.Int64 == cur.DivisionID
		}
		final := make([]int64, 0, len(desired)+len(current))
		for _, lid := range desired {
			l, exists := info[lid]
			if !exists {
				return apperr.Invalid("Label tidak ditemukan.")
			}
			if !inScope(l.DivisionID) {
				// Label divisi lain yang memang sudah menempel boleh ikut terkirim; ia dipertahankan di bawah.
				if attached[lid] {
					continue
				}
				return ErrLabelOutOfScope
			}
			if !l.IsActive && !attached[lid] {
				return apperr.Invalid("Label yang sudah nonaktif tidak bisa dipasang.")
			}
			final = append(final, lid)
		}
		for _, l := range current {
			if !inScope(l.DivisionID) {
				final = append(final, l.LabelID)
			}
		}
		old := make([]int64, 0, len(current))
		for _, l := range current {
			old = append(old, l.LabelID)
		}
		slices.Sort(final)
		slices.Sort(old)
		if slices.Equal(final, old) {
			return nil
		}

		if err := q.DeleteTaskLabels(ctx, id); err != nil {
			return err
		}
		for _, lid := range final {
			if err := q.AddTaskLabel(ctx, sqlc.AddTaskLabelParams{TaskID: id, LabelID: lid}); err != nil {
				return err
			}
		}
		if next, err = q.BumpTaskVersion(ctx, id); err != nil {
			return err
		}
		return audit.Change(ctx, q, actor.auditActor(), "task_labels_changed", "task", id,
			map[string]any{"label_ids": old}, map[string]any{"label_ids": final})
	})
	return next, err
}

// maxDeliverableLinks: batas tautan Deliverable per task (revisi 72).
const maxDeliverableLinks = 20

// ErrDeliverableLinkNotFound: tautan sudah dihapus orang lain, atau id-nya milik task lain.
var ErrDeliverableLinkNotFound = errors.New("tautan deliverable tidak ditemukan")

// AddDeliverableLink menambah satu tautan Deliverable. Hak sama dengan mengubah Deliverable: pemimpin divisi task
// atau PIC task (BR-02). Duplikat di task yang sama dan tautan ke-21 ditolak (revisi 72).
func (s *Service) AddDeliverableLink(ctx context.Context, actor Actor, id string, version int32, link string) (int64, int32, error) {
	u, err := cleanURL(link)
	if err != nil {
		return 0, 0, err
	}
	if !u.Valid {
		return 0, 0, apperr.Invalid("Isi tautan deliverable dulu.")
	}
	var linkID int64
	next := version
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		if _, err := lockTask(ctx, q, id, version); err != nil {
			return err
		}
		ok, err := canContribute(ctx, q, actor, id)
		if err != nil {
			return err
		}
		if !ok {
			return errDeliverableForbidden
		}
		// Baris task sudah dikunci, jadi hitungan dan cek duplikat ini tidak bisa disalip permintaan lain.
		links, err := q.ListDeliverableLinks(ctx, id)
		if err != nil {
			return err
		}
		for _, l := range links {
			if l.Url == u.String {
				return apperr.Invalid("Tautan ini sudah ada di Deliverable task ini.")
			}
		}
		if len(links) >= maxDeliverableLinks {
			return apperr.Invalid(fmt.Sprintf("Satu task paling banyak punya %d tautan deliverable. Hapus salah satu dulu.", maxDeliverableLinks))
		}
		if linkID, err = q.AddDeliverableLink(ctx, sqlc.AddDeliverableLinkParams{TaskID: id, Url: u.String, CreatedBy: pgtype.Int8{Int64: actor.ID, Valid: true}}); err != nil {
			return err
		}
		if next, err = q.SyncTaskDeliverable(ctx, id); err != nil {
			return err
		}
		return audit.Change(ctx, q, actor.auditActor(), "task_deliverable_link_added", "task", id,
			nil, map[string]any{"url": u.String})
	})
	return linkID, next, err
}

// RemoveDeliverableLink menghapus satu tautan Deliverable dengan hak yang sama seperti menambah. Barisnya hilang
// permanen; alamatnya tetap tercatat di audit log.
func (s *Service) RemoveDeliverableLink(ctx context.Context, actor Actor, id string, version int32, linkID int64) (int32, error) {
	next := version
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		if _, err := lockTask(ctx, q, id, version); err != nil {
			return err
		}
		ok, err := canContribute(ctx, q, actor, id)
		if err != nil {
			return err
		}
		if !ok {
			return errDeliverableForbidden
		}
		removed, err := q.DeleteDeliverableLink(ctx, sqlc.DeleteDeliverableLinkParams{ID: linkID, TaskID: id})
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrDeliverableLinkNotFound
		}
		if err != nil {
			return err
		}
		if next, err = q.SyncTaskDeliverable(ctx, id); err != nil {
			return err
		}
		return audit.Change(ctx, q, actor.auditActor(), "task_deliverable_link_removed", "task", id,
			map[string]any{"url": removed}, nil)
	})
	return next, err
}

// Delete menandai task terhapus (FR-TASK-16). Datanya tetap ada untuk audit, tetapi hilang dari semua daftar.
// Seri task berulang tetap berjalan.
func (s *Service) Delete(ctx context.Context, actor Actor, id string, version int32) error {
	return s.deleteTask(ctx, actor, id, version, false)
}

// DeleteAndStopSeries menghapus task dan menghentikan serinya dalam satu transaksi (revisi 31): menghapus
// kemunculan saja tidak menghentikan pengulangan, dan pemakai sering mengira sebaliknya. Manajer, atau pembuat
// task selama belum Completed (revisi 58).
func (s *Service) DeleteAndStopSeries(ctx context.Context, actor Actor, id string, version int32) error {
	return s.deleteTask(ctx, actor, id, version, true)
}

func (s *Service) deleteTask(ctx context.Context, actor Actor, id string, version int32, stop bool) error {
	if actor.Role != RoleManager && actor.Role != RoleStaff {
		return errDeleteForbidden
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		cur, err := lockTask(ctx, q, id, version)
		if err != nil {
			return err
		}
		actor = actor.On(cur.DivisionID, false)
		if actor.Role != RoleManager && !CanEditOwn(actor.Creator(cur.RequestedBy), Status(cur.Status)) {
			return errDeleteForbidden
		}
		// Rujukan seri dibaca sebelum soft delete: GetTaskSeriesRef memfilter NOT is_deleted, jadi sesudahnya task
		// ini sudah tidak terbaca dan hasilnya ErrNoRows (bug produksi revisi 31, T-0026).
		var seriesID int64
		if stop {
			ref, err := q.GetTaskSeriesRef(ctx, id)
			if errors.Is(err, pgx.ErrNoRows) {
				return ErrNotFound
			}
			if err != nil {
				return err
			}
			if !ref.SeriesID.Valid {
				return apperr.Invalid("Task ini tidak berulang, jadi tidak ada pengulangan yang bisa dihentikan.")
			}
			seriesID = ref.SeriesID.Int64
		}
		if err := q.SoftDeleteTask(ctx, id); err != nil {
			return err
		}
		if err := q.WithdrawBorrowsOfTask(ctx, id); err != nil {
			return err
		}
		if err := audit.Change(ctx, q, actor.auditActor(), "task_deleted", "task", id, map[string]any{"title": cur.Title}, nil); err != nil {
			return err
		}
		// Revisi 64: permintaan terbuka di task ini selesai bersama hapusnya.
		if err := closeRequests(ctx, q, actor, id, "done", RequestCheck, RequestDelete); err != nil {
			return err
		}
		if !stop {
			return nil
		}
		return stopSeries(ctx, q, actor, id, seriesID)
	})
}

func dateOf(d pgtype.Date) string {
	if !d.Valid {
		return ""
	}
	return d.Time.Format("2006-01-02")
}
