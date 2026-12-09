package testdb

import (
	"context"
	"testing"
)

// Revisi 64: turun, naik, turun 000036 di transaksi yang di-rollback. Turun membuang keempat tabel dan fungsi trigger
// tanpa menyentuh task; naik membuatnya lagi dan trigger kembali mengirim pg_notify.
func TestTurunNaik000036(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	div := Division(t, pool, "Marketing", true)
	u := User(t, pool, "staf.n", "staff", div, true)
	if _, err := pool.Exec(ctx, `INSERT INTO tasks (title, urgency, division_id, requested_by) VALUES ('Poster', 'low', $1, $2)`, div, u); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO notifications (user_id, kind, task_id) VALUES ($1, 'pic_task', 'T-0001')`, u); err != nil {
		t.Fatal(err)
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	count := func() (n int) {
		t.Helper()
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM information_schema.tables WHERE table_name IN
			('notifications', 'task_requests', 'push_subscriptions', 'notification_settings')`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	for i, step := range []string{"000036_notifications.down.sql", "000036_notifications.up.sql", "000036_notifications.down.sql"} {
		if _, err := tx.Exec(ctx, downSQL(t, step)); err != nil {
			t.Fatalf("langkah %d %s: %v", i+1, step, err)
		}
		want := 0
		if i == 1 {
			want = 4
		}
		if n := count(); n != want {
			t.Fatalf("sesudah %s: %d tabel notifikasi, mau %d", step, n, want)
		}
	}
	var tasks int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM tasks`).Scan(&tasks); err != nil || tasks != 1 {
		t.Fatalf("task sesudah turun: %d (err %v)", tasks, err)
	}
}
