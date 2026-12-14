package testdb

import (
	"context"
	"testing"
)

// Revisi 69: turun 000040 lalu naik lagi, di transaksi yang di-rollback. Notifikasi panggilan ikut dibuang saat turun;
// notifikasi task lama tetap ada di kedua arah.
func TestTurunNaik000040(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	mkt := Division(t, pool, "Marketing", true)
	staf := User(t, pool, "staf.m", "staff", mkt, true)
	rekan := User(t, pool, "rekan.m", "staff", mkt, true)
	for _, q := range []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO tasks (id, title, urgency, division_id, requested_by) VALUES ('T-0001', 'Poster', 'low', $1, $2)`,
			[]any{mkt, staf}},
		{`INSERT INTO notifications (user_id, kind, task_id, actor_id) VALUES ($1, 'pic_task', 'T-0001', $2)`,
			[]any{rekan, staf}},
		{`INSERT INTO calls (caller_id, division_id, everyone, message) VALUES ($1, $2, false, 'Rapat')`,
			[]any{staf, mkt}},
		{`INSERT INTO notifications (user_id, kind, call_id, actor_id) SELECT $1, 'panggilan', id, $2 FROM calls`,
			[]any{rekan, staf}},
	} {
		if _, err := pool.Exec(ctx, q.sql, q.args...); err != nil {
			t.Fatalf("%s: %v", q.sql, err)
		}
	}
	// Panggilan tanpa call_id, atau dengan task, ditolak CHECK.
	if _, err := pool.Exec(ctx, `INSERT INTO notifications (user_id, kind, actor_id) VALUES ($1, 'panggilan', $2)`,
		rekan, staf); err == nil {
		t.Fatal("panggilan tanpa call_id diterima")
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	count := func(where string) (n int) {
		t.Helper()
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM notifications WHERE `+where).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if _, err := tx.Exec(ctx, downSQL(t, "000040_panggilan.down.sql")); err != nil {
		t.Fatalf("turun: %v", err)
	}
	if n := count("kind = 'pic_task'"); n != 1 {
		t.Fatalf("sesudah turun: notifikasi task %d, mau 1", n)
	}
	var tables int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM information_schema.tables WHERE table_name = 'calls'`).Scan(&tables); err != nil || tables != 0 {
		t.Fatalf("tabel calls sesudah turun: %d %v", tables, err)
	}
	if _, err := tx.Exec(ctx, downSQL(t, "000040_panggilan.up.sql")); err != nil {
		t.Fatalf("naik lagi: %v", err)
	}
	if n := count("kind = 'pic_task'"); n != 1 {
		t.Fatalf("sesudah naik: notifikasi task %d, mau 1", n)
	}
	if _, err := tx.Exec(ctx, `INSERT INTO calls (caller_id, division_id, everyone) VALUES ($1, $2, true)`, staf, mkt); err != nil {
		t.Fatalf("calls sesudah naik: %v", err)
	}
}
