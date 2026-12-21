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

// Latihan migrasi 42 ke 43 dengan dump produksi: hash subtask_result_links naik pertama dan kedua berbeda. Test ini
// membuktikan bedanya hanya created_at (DEFAULT now(), waktu mulai transaksi migrasi): isi lain sama per baris
// termasuk id dan urutannya, dan setiap tautan lama ada dengan alamat yang sama (sesudah btrim).
func TestNaikUlang000043HanyaCreatedAt(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	mkt := Division(t, pool, "Marketing", true)
	staf := User(t, pool, "staf.m", "staff", mkt, true)
	if _, err := pool.Exec(ctx, `INSERT INTO tasks (id, title, urgency, division_id, requested_by) VALUES
		('T-0001', 'Poster', 'low', $1, $2)`, mkt, staf); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO task_subtasks (task_id, title, position) VALUES
		('T-0001', 'A', 0), ('T-0001', 'B', 1), ('T-0001', 'C', 2), ('T-0001', 'D', 3)`); err != nil {
		t.Fatal(err)
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	run := func(name string) {
		t.Helper()
		if _, err := tx.Exec(ctx, downSQL(t, name)); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
	}
	// Rumus hash sama dengan scripts/latihan-migrasi.sql, dengan created_at juga dikecualikan.
	snapshot := func() (n int, hash string, lost int, nowCreated bool) {
		t.Helper()
		err := tx.QueryRow(ctx, `SELECT count(*), md5(coalesce(string_agg((to_jsonb(l) - '{updated_at,created_at}'::text[])::text,
			chr(10) ORDER BY (to_jsonb(l) - '{updated_at,created_at}'::text[])::text), '')), bool_and(created_at = now())
			FROM subtask_result_links l`).Scan(&n, &hash, &nowCreated)
		if err != nil {
			t.Fatal(err)
		}
		err = tx.QueryRow(ctx, `SELECT count(*) FROM task_subtasks s WHERE btrim(s.deliverable_url) <> ''
			AND (SELECT l.url FROM subtask_result_links l WHERE l.subtask_id = s.id ORDER BY l.id LIMIT 1)
			IS DISTINCT FROM btrim(s.deliverable_url)`).Scan(&lost)
		if err != nil {
			t.Fatal(err)
		}
		return
	}
	// Keadaan versi 42 seperti dump produksi: tautan hanya di kolom lama, satu dengan spasi di tepi.
	run("000043_subtask_result_links.down.sql")
	if _, err := tx.Exec(ctx, `UPDATE task_subtasks SET deliverable_url = CASE title
		WHEN 'A' THEN 'https://drive.google.com/a' WHEN 'C' THEN '  https://contoh.id/c  '
		WHEN 'D' THEN 'http://contoh.id/d' ELSE '' END WHERE task_id = 'T-0001'`); err != nil {
		t.Fatal(err)
	}
	run("000043_subtask_result_links.up.sql")
	n1, h1, lost1, now1 := snapshot()
	run("000043_subtask_result_links.down.sql")
	run("000043_subtask_result_links.up.sql")
	n2, h2, lost2, now2 := snapshot()
	if n1 != 3 || n2 != 3 || h1 != h2 {
		t.Fatalf("isi naik pertama dan kedua beda: %d %s lawan %d %s", n1, h1, n2, h2)
	}
	if lost1 != 0 || lost2 != 0 {
		t.Fatalf("tautan lama hilang atau berubah: %d dan %d", lost1, lost2)
	}
	if !now1 || !now2 {
		t.Fatal("created_at tautan pindahan bukan now() transaksi migrasi")
	}
}
