package testdb

import (
	"context"
	"os"
	"strings"
	"testing"
)

// Laporan sebelum rilis revisi 77 dan 78 dijalankan Rifky di produksi (skema 43). Test ini menjalankan setiap query
// di skema terbaru, memastikan tidak ada yang menyentuh tabel baru, dan Q6 menemukan task Direksi berPIC Staf.
func TestLaporanR78(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	b, err := os.ReadFile("../../../deploy/sql/laporan-r78.sql")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(stripComments(string(b)), "direksi_views") || strings.Contains(stripComments(string(b)), "dashboard") {
		t.Fatal("laporan memakai tabel atau kolom yang belum ada di skema 43")
	}
	mkt := Division(t, pool, "Marketing", true)
	dir := DireksiDivision(t, pool)
	boss := User(t, pool, "direksi.a", "direksi", dir, true)
	staf := User(t, pool, "staf.m", "staff", mkt, true)
	if _, err := pool.Exec(ctx, `INSERT INTO tasks (id, title, urgency, division_id, requested_by) VALUES
		('T-0001', 'Arahan', 'low', $1, $2)`, dir, boss); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO task_assignees (task_id, user_id, assigned_by) VALUES ('T-0001', $1, $2)`,
		staf, boss); err != nil {
		t.Fatal(err)
	}

	found := false
	n := 0
	for _, stmt := range strings.Split(string(b), ";\n") {
		if strings.TrimSpace(stripComments(stmt)) == "" {
			continue
		}
		n++
		rows, err := pool.Query(ctx, stmt)
		if err != nil {
			t.Fatalf("%v\n%s", err, stmt)
		}
		for rows.Next() {
			vals, err := rows.Values()
			if err != nil {
				t.Fatal(err)
			}
			if strings.Contains(stmt, "divisi_pic") && vals[0] == "T-0001" {
				found = true
			}
		}
		if err := rows.Err(); err != nil {
			t.Fatalf("%v\n%s", err, stmt)
		}
		rows.Close()
	}
	if n != 7 {
		t.Errorf("laporan berisi %d query, mau 7 (Q1 sampai Q7)", n)
	}
	if !found {
		t.Error("Q6 tidak menemukan task Direksi T-0001 berPIC Staf")
	}
}
