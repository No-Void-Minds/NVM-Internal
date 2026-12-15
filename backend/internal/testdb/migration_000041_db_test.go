package testdb

import (
	"context"
	"testing"
)

// Revisi 72: naik 000041 memindah tautan lama jadi item pertama, turun mengembalikan item pertama ke kolom lama.
// Diuji turun, naik, turun, naik di transaksi yang di-rollback.
func TestTurunNaik000041(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	mkt := Division(t, pool, "Marketing", true)
	staf := User(t, pool, "staf.m", "staff", mkt, true)
	if _, err := pool.Exec(ctx, `INSERT INTO tasks (id, title, urgency, division_id, requested_by, deliverable_url) VALUES
		('T-0001', 'Poster', 'low', $1, $2, 'https://drive.google.com/lama'), ('T-0002', 'Video', 'low', $1, $2, NULL)`,
		mkt, staf); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO task_deliverable_links (task_id, url) VALUES
		('T-0001', 'https://drive.google.com/lama'), ('T-0001', 'https://contoh.id/kedua')`); err != nil {
		t.Fatal(err)
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	column := func(id string) (u *string) {
		t.Helper()
		if err := tx.QueryRow(ctx, `SELECT deliverable_url FROM tasks WHERE id = $1`, id).Scan(&u); err != nil {
			t.Fatal(err)
		}
		return u
	}
	links := func() (out []string) {
		t.Helper()
		rows, err := tx.Query(ctx, `SELECT task_id || ' ' || url FROM task_deliverable_links ORDER BY id`)
		if err != nil {
			t.Fatal(err)
		}
		defer rows.Close()
		for rows.Next() {
			var s string
			if err := rows.Scan(&s); err != nil {
				t.Fatal(err)
			}
			out = append(out, s)
		}
		return out
	}
	for round := 1; round <= 2; round++ {
		if _, err := tx.Exec(ctx, downSQL(t, "000041_deliverable_links.down.sql")); err != nil {
			t.Fatalf("turun %d: %v", round, err)
		}
		if u := column("T-0001"); u == nil || *u != "https://drive.google.com/lama" {
			t.Fatalf("turun %d: kolom lama %v, mau tautan pertama", round, u)
		}
		if u := column("T-0002"); u != nil {
			t.Fatalf("turun %d: task tanpa tautan berisi %v", round, *u)
		}
		if _, err := tx.Exec(ctx, downSQL(t, "000041_deliverable_links.up.sql")); err != nil {
			t.Fatalf("naik %d: %v", round, err)
		}
		if got := links(); len(got) != 1 || got[0] != "T-0001 https://drive.google.com/lama" {
			t.Fatalf("naik %d: tautan %v, mau satu tautan lama", round, got)
		}
		// Bentuk baru menerima tautan kedua, sama seperti sebelum turun.
		if _, err := tx.Exec(ctx, `INSERT INTO task_deliverable_links (task_id, url) VALUES ('T-0001', 'https://contoh.id/kedua')`); err != nil {
			t.Fatalf("naik %d: tautan kedua: %v", round, err)
		}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO task_deliverable_links (task_id, url) VALUES ('T-0002', 'javascript:alert(1)')`); err == nil {
		t.Fatal("tautan javascript diterima CHECK")
	}
}
