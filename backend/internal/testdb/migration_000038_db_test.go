package testdb

import (
	"context"
	"testing"
)

// Revisi 68: turun 000039 lalu 000038, naik lagi keduanya, di transaksi yang di-rollback. PIC pinjaman yang masih
// menunggu menjadi PIC aktif saat 000039 turun; notifikasi access_* dan borrow_* ikut dibuang; task lama tidak tersentuh.
func TestTurunNaik000038dan000039(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	mkt := Division(t, pool, "Marketing", true)
	cre := Division(t, pool, "Creative", true)
	staf := User(t, pool, "staf.m", "staff", mkt, true)
	pinjam := User(t, pool, "staf.c", "staff", cre, true)
	for _, q := range []struct {
		sql  string
		args []any
	}{
		{`INSERT INTO tasks (id, title, urgency, division_id, requested_by) VALUES ('T-0001', 'Poster', 'low', $1, $2)`,
			[]any{mkt, staf}},
		{`INSERT INTO access_requests (requester_id, division_id, kind, requester_division_id, until)
		 VALUES ($1, $2, 'task', $3, now() + interval '1 day')`, []any{staf, cre, mkt}},
		{`INSERT INTO pic_borrows (task_id, user_id, division_id, requested_by) VALUES ('T-0001', $1, $2, $3)`,
			[]any{pinjam, cre, staf}},
	} {
		if _, err := pool.Exec(ctx, q.sql, q.args...); err != nil {
			t.Fatalf("%s: %v", q.sql, err)
		}
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	tables := func() (n int) {
		t.Helper()
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM information_schema.tables
			WHERE table_name IN ('access_requests', 'pic_borrows')`).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	steps := []struct {
		file   string
		tables int
	}{
		{"000039_pic_pinjaman.down.sql", 1},
		{"000038_akses_izin.down.sql", 0},
		{"000038_akses_izin.up.sql", 1},
		{"000039_pic_pinjaman.up.sql", 2},
	}
	for i, s := range steps {
		if _, err := tx.Exec(ctx, downSQL(t, s.file)); err != nil {
			t.Fatalf("langkah %d %s: %v", i+1, s.file, err)
		}
		if got := tables(); got != s.tables {
			t.Fatalf("sesudah %s: %d tabel, mau %d", s.file, got, s.tables)
		}
		if i == 0 {
			var n int
			if err := tx.QueryRow(ctx, `SELECT count(*) FROM task_assignees WHERE task_id = 'T-0001' AND user_id = $1`,
				pinjam).Scan(&n); err != nil || n != 1 {
				t.Fatalf("PIC pinjaman menunggu jadi PIC aktif: %d %v", n, err)
			}
		}
	}
	// Fungsi pemeriksa pinjaman kembali membaca pic_borrows sesudah naik.
	var ok bool
	if err := tx.QueryRow(ctx, `SELECT task_borrowed_into('T-0001', $1)`, cre).Scan(&ok); err != nil || ok {
		t.Fatalf("task_borrowed_into tanpa pinjaman disetujui: %v %v", ok, err)
	}
}
