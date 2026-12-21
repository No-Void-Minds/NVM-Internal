package audit

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"nvm-internal/internal/db/sqlc"
)

// Categories dipakai filter "Jenis aksi" di halaman Audit Log. Kategori task ditambahkan di Sprint 3.
var Categories = map[string][]string{
	"auth": {
		"login_success", "login_failed", "account_locked", "logout",
		"password_changed", "password_change_failed",
	},
	"account": {
		"user_created", "user_updated", "user_activated", "user_deactivated",
		"password_reset", "user_unlocked", "profile_updated",
		// Revisi 60: cabut semua sesi dan penanda akun layanan.
		"sessions_revoked", "user_service_on", "user_service_off",
		// Revisi 66: hapus data nonaktif.
		"user_deleted",
	},
	"division": {
		"division_created", "division_renamed", "division_activated", "division_deactivated", "division_deleted",
		// Revisi 77: tautan Dashboard divisi, dengan nilai lama dan baru.
		"division_dashboard_changed",
		// Revisi 78: divisi direksi baru dan daftar divisi yang boleh dilihatnya.
		"direksi_division_created", "direksi_views_changed",
	},
	"label": {
		"label_created", "label_updated", "label_activated", "label_deactivated", "label_deleted",
	},
	"task": {
		"task_created", "task_updated", "task_deleted", "task_pics_changed",
		"task_labels_changed", "task_deliverable_changed", "task_status_changed",
		// Revisi 72: Deliverable berisi daftar tautan; task_deliverable_changed tetap untuk riwayat lama.
		"task_deliverable_link_added", "task_deliverable_link_removed",
		// Revisi 76: tautan hasil sub task berupa daftar.
		"subtask_result_link_added", "subtask_result_link_removed",
		"attachment_added", "attachment_deleted",
		"subtask_added", "subtask_removed", "subtask_renamed",
		"subtask_assignees_changed", "subtask_reordered",
		"subtask_checked", "subtask_unchecked",
		// Revisi 64: permintaan dari PIC ke pembuat task.
		"task_request_created", "task_request_rejected", "task_request_done", "task_request_closed",
		// Revisi 19: task berulang.
		"series_created", "series_updated", "series_stopped", "occurrence_created",
	},
	// Revisi 21 dan 24: hanya perubahan Manajer pada isian dan lampiran orang lain yang tercatat,
	// bukan yang dilakukan Staf pada jamnya sendiri.
	"activity": {
		"activity_updated", "activity_file_added", "activity_file_deleted",
	},
	// Revisi 30: semua tulisan di Timeline, yang hanya dilakukan Manajer.
	"timeline": {
		"timeline_event_created", "timeline_event_updated", "timeline_event_deleted",
		"timeline_note_created", "timeline_note_updated", "timeline_note_deleted",
	},
	// Whiteboard: hanya penghapusan, pemulihan, dan hapus permanen. Perubahan isi dicatat di riwayat per papan.
	"whiteboard": {"wb_deleted", "wb_restored", "wb_purged"},
	// Revisi 68: izin lihat divisi lain dan PIC pinjaman lintas divisi.
	"akses": {
		"access_requested", "access_approved", "access_rejected", "access_cancelled", "access_revoked",
		"borrow_requested", "borrow_approved", "borrow_rejected", "borrow_withdrawn",
	},
	// Revisi 69: Panggil tim.
	"panggilan": {"call_sent"},
}

const PageSize = 50

var ErrUnknownCategory = errors.New("kategori audit tidak dikenal")

type Filter struct {
	From     *time.Time
	To       *time.Time
	ActorID  *int64
	Category string
	// Divisi pelaku saat ini; NoDivision untuk Direksi, Admin, akun layanan, dan baris tanpa pelaku.
	Division   *int64
	NoDivision bool
	// Scope: batas lihat Manajer (revisi 68, jawaban e5), akun layanan, Direksi, dan Sekretaris (revisi 78 e7); nil
	// untuk Admin.
	Scope []int64
	// Exclude: aksi yang tidak boleh terlihat pelaku (Direksi tanpa kategori Aktivitas, revisi 73).
	Exclude []string
	Page    int // dimulai dari 1
}

// List mengambil satu halaman audit log, terbaru di atas. Satu baris lebih diminta dari ukuran
// halaman untuk mengetahui apakah masih ada halaman berikutnya tanpa query COUNT terpisah.
func List(ctx context.Context, q *sqlc.Queries, f Filter) ([]sqlc.ListAuditLogsRow, bool, error) {
	actions := []string{}
	if f.Category != "" {
		a, ok := Categories[f.Category]
		if !ok {
			return nil, false, ErrUnknownCategory
		}
		actions = a
	}
	page := max(f.Page, 1)

	p := sqlc.ListAuditLogsParams{
		Actions:        actions,
		ExcludeActions: append([]string{}, f.Exclude...),
		RowLimit:       PageSize + 1,
		RowOffset:      int32((page - 1) * PageSize),
		NoDivision:     f.NoDivision,
	}
	if f.Division != nil {
		p.DivisionID = pgtype.Int8{Int64: *f.Division, Valid: true}
	}
	p.Scoped, p.ScopeDivisions = f.Scope != nil, append([]int64{}, f.Scope...)
	if f.From != nil {
		p.FromTime = pgtype.Timestamptz{Time: *f.From, Valid: true}
	}
	if f.To != nil {
		p.ToTime = pgtype.Timestamptz{Time: *f.To, Valid: true}
	}
	if f.ActorID != nil {
		p.ActorID = pgtype.Int8{Int64: *f.ActorID, Valid: true}
	}

	rows, err := q.ListAuditLogs(ctx, p)
	if err != nil {
		return nil, false, err
	}
	if len(rows) > PageSize {
		return rows[:PageSize], true, nil
	}
	return rows, false, nil
}
