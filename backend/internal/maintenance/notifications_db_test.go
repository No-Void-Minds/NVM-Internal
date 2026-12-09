package maintenance

import (
	"context"
	"testing"
	"time"

	"nvm-internal/internal/storage"
	"nvm-internal/internal/testdb"
)

// Revisi 64: notifikasi lebih dari 90 hari dihapus, sudah dibaca atau belum; dry run hanya menghitung.
func TestRunMenghapusNotifikasiLama(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t)
	store, err := storage.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	div := testdb.Division(t, pool, "Marketing", true)
	u := testdb.User(t, pool, "staf.a", "staff", div, true)
	if _, err := pool.Exec(ctx, `INSERT INTO tasks (title, urgency, division_id, requested_by) VALUES ('Poster', 'low', $1, $2)`, div, u); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO notifications (user_id, kind, task_id, created_at, read_at) VALUES
		($1, 'pic_task', 'T-0001', now() - interval '91 days', NULL),
		($1, 'task_ready', 'T-0001', now() - interval '95 days', now()),
		($1, 'task_completed', 'T-0001', now() - interval '89 days', NULL)`, u); err != nil {
		t.Fatal(err)
	}
	left := func() int {
		var n int
		if err := pool.QueryRow(ctx, `SELECT count(*) FROM notifications`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	r, err := Run(ctx, pool, store, time.Now(), true)
	if err != nil || r.OldNotifications != 2 || left() != 3 {
		t.Fatalf("dry run: err %v, dihitung %d, tersisa %d", err, r.OldNotifications, left())
	}
	r, err = Run(ctx, pool, store, time.Now(), false)
	if err != nil || r.OldNotifications != 2 || left() != 1 {
		t.Fatalf("hapus: err %v, dihapus %d, tersisa %d", err, r.OldNotifications, left())
	}
}
