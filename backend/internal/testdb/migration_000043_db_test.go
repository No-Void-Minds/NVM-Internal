package testdb

import (
	"context"
	"testing"
)

// Revisi 76: naik 000043 memindah tautan hasil sub task jadi item pertama, turun mengembalikan item pertama ke kolom
// lama. Diuji turun, naik, turun, naik di transaksi yang di-rollback.
func TestTurunNaik000043(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	mkt := Division(t, pool, "Marketing", true)
	staf := User(t, pool, "staf.m", "staff", mkt, true)
	if _, err := pool.Exec(ctx, `INSERT INTO tasks (id, title, urgency, division_id, requested_by) VALUES
		('T-0001', 'Poster', 'low', $1, $2)`, mkt, staf); err != nil {
		t.Fatal(err)
	}
	var withLink, without int64
	if err := pool.QueryRow(ctx, `INSERT INTO task_subtasks (task_id, title, position, deliverable_url)
		VALUES ('T-0001', 'Desain', 0, 'https://drive.google.com/lama') RETURNING id`).Scan(&withLink); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO task_subtasks (task_id, title, position)
		VALUES ('T-0001', 'Caption', 1) RETURNING id`).Scan(&without); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO subtask_result_links (subtask_id, url) VALUES
		($1, 'https://drive.google.com/lama'), ($1, 'https://contoh.id/kedua')`, withLink); err != nil {
		t.Fatal(err)
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	column := func(id int64) (u string) {
		t.Helper()
		if err := tx.QueryRow(ctx, `SELECT deliverable_url FROM task_subtasks WHERE id = $1`, id).Scan(&u); err != nil {
			t.Fatal(err)
		}
		return u
	}
	links := func() (out []string) {
		t.Helper()
		rows, err := tx.Query(ctx, `SELECT url FROM subtask_result_links WHERE subtask_id = $1 ORDER BY id`, withLink)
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
		if _, err := tx.Exec(ctx, downSQL(t, "000043_subtask_result_links.down.sql")); err != nil {
			t.Fatalf("turun %d: %v", round, err)
		}
		if u := column(withLink); u != "https://drive.google.com/lama" {
			t.Fatalf("turun %d: kolom lama %q, mau tautan pertama", round, u)
		}
		if u := column(without); u != "" {
			t.Fatalf("turun %d: sub task tanpa tautan berisi %q", round, u)
		}
		if _, err := tx.Exec(ctx, downSQL(t, "000043_subtask_result_links.up.sql")); err != nil {
			t.Fatalf("naik %d: %v", round, err)
		}
		if got := links(); len(got) != 1 || got[0] != "https://drive.google.com/lama" {
			t.Fatalf("naik %d: tautan %v, mau satu tautan lama", round, got)
		}
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM subtask_result_links WHERE subtask_id = $1`, without).Scan(&n); err != nil || n != 0 {
			t.Fatalf("naik %d: sub task tanpa tautan punya %d tautan, err %v", round, n, err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO subtask_result_links (subtask_id, url) VALUES ($1, 'https://contoh.id/kedua')`, withLink); err != nil {
			t.Fatalf("naik %d: tautan kedua: %v", round, err)
		}
	}
	// Menghapus sub task ikut menghapus tautannya.
	if _, err := tx.Exec(ctx, `DELETE FROM task_subtasks WHERE id = $1`, withLink); err != nil {
		t.Fatal(err)
	}
	if got := links(); len(got) != 0 {
		t.Fatalf("tautan sub task terhapus masih ada: %v", got)
	}
	// Terakhir, karena galat CHECK membatalkan transaksinya.
	if _, err := tx.Exec(ctx, `INSERT INTO subtask_result_links (subtask_id, url) VALUES ($1, 'javascript:alert(1)')`, without); err == nil {
		t.Fatal("tautan javascript diterima CHECK")
	}
}
