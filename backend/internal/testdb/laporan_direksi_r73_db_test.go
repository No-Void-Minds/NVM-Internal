package testdb

import (
	"context"
	"os"
	"strings"
	"testing"
)

// Laporan sebelum rilis revisi 73 dijalankan Rifky di produksi (skema 41) tanpa pernah dicoba di sana. Test ini
// menjalankan setiap query di skema terbaru dan memastikan task Direksi yang belum selesai muncul di Q3.
func TestLaporanDireksiR73(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	b, err := os.ReadFile("../../../deploy/sql/laporan-direksi-r73.sql")
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(b), "is_direksi") || strings.Contains(string(b), "scope") {
		t.Fatal("laporan memakai kolom yang belum ada di skema 41")
	}
	mkt := Division(t, pool, "Marketing", true)
	Division(t, pool, "Commerce", true)
	direksi := User(t, pool, "direksi.a", "direksi", 0, true)
	staf := User(t, pool, "staf.m", "staff", mkt, true)
	if _, err := pool.Exec(ctx, `INSERT INTO tasks (id, title, urgency, division_id, requested_by) VALUES
		('T-0001', 'Kampanye', 'low', $1, $2)`, mkt, direksi); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO task_assignees (task_id, user_id, assigned_by) VALUES ('T-0001', $1, $2)`,
		staf, direksi); err != nil {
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
			if strings.Contains(stmt, "AS pic") && vals[0] == "T-0001" {
				found = true
			}
		}
		if err := rows.Err(); err != nil {
			t.Fatalf("%v\n%s", err, stmt)
		}
		rows.Close()
	}
	if n != 8 {
		t.Errorf("laporan berisi %d query, mau 8 (Q1 sampai Q8)", n)
	}
	if !found {
		t.Error("Q3 tidak menemukan task Direksi T-0001")
	}
}
