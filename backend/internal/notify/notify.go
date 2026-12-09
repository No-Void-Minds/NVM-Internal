// Package notify menulis notifikasi lonceng (revisi 64, docs/notifikasi.md). Notifikasi ditulis di transaksi yang
// sama dengan perubahannya; trigger notifications_announce mengabarkan server lewat pg_notify setelah commit, jadi
// realtime dan Web Push tidak perlu dipanggil dari setiap service.
package notify

import (
	"context"

	"github.com/jackc/pgx/v5/pgtype"

	"nvm-internal/internal/db/sqlc"
)

// Jenis notifikasi, sama dengan CHECK di migrasi 000036.
const (
	PICTask         = "pic_task"
	PICSubtask      = "pic_subtask"
	TaskReady       = "task_ready"
	TaskRevision    = "task_revision"
	TaskCompleted   = "task_completed"
	RequestCheck    = "request_check"
	RequestDelete   = "request_delete"
	RequestRejected = "request_rejected"
	RequestDone     = "request_done"
	ReminderStale   = "reminder_stale"
)

// Channel adalah kanal pg_notify yang diisi trigger notifications_announce dengan "<user_id> <notification_id>".
const Channel = "notifications"

type Event struct {
	Kind      string
	TaskID    string
	SubtaskID int64
	RequestID int64
	// ActorID 0 berarti tanpa pelaku (pengingat). Pelaku tidak pernah menerima notifikasi atas tindakannya.
	ActorID int64
	To      []int64
}

// Send menulis notifikasi untuk penerima yang lolos saringan InsertNotifications (aktif, bukan pelaku).
func Send(ctx context.Context, q *sqlc.Queries, e Event) error {
	if len(e.To) == 0 {
		return nil
	}
	return q.InsertNotifications(ctx, sqlc.InsertNotificationsParams{
		Kind: e.Kind, TaskID: e.TaskID, UserIds: e.To,
		SubtaskID: opt(e.SubtaskID), RequestID: opt(e.RequestID), ActorID: opt(e.ActorID),
	})
}

func opt(v int64) pgtype.Int8 { return pgtype.Int8{Int64: v, Valid: v != 0} }
