package testdb

import (
	"context"
	"os"
	"strings"
	"testing"
)

// Query laporan sebelum rilis revisi 68 dijalankan Rifky di produksi tanpa pernah dicoba di sana; test ini memastikan
// setiap query cocok dengan skema dan query PIC akun layanan menemukan task aktif yang memang dipegang cocom.
func TestLaporanAksesR68(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	b, err := os.ReadFile("../../../deploy/sql/laporan-akses-r68.sql")
	if err != nil {
		t.Fatal(err)
	}
	mkt := Division(t, pool, "Marketing", true)
	staf := User(t, pool, "staf.m", "staff", mkt, true)
	cocom := User(t, pool, "cocom", "manager", mkt, true)
	for _, q := range []struct {
		sql  string
		args []any
	}{
		{`UPDATE users SET is_service = true, division_id = NULL WHERE id = $1`, []any{cocom}},
		{`INSERT INTO tasks (id, title, urgency, division_id, requested_by) VALUES ('T-0001', 'Poster', 'low', $1, $2)`,
			[]any{mkt, staf}},
		{`INSERT INTO task_assignees (task_id, user_id, assigned_by) VALUES ('T-0001', $1, $2)`, []any{cocom, staf}},
	} {
		if _, err := pool.Exec(ctx, q.sql, q.args...); err != nil {
			t.Fatalf("%s: %v", q.sql, err)
		}
	}

	found := false
	for _, stmt := range strings.Split(string(b), ";\n") {
		if strings.TrimSpace(stripComments(stmt)) == "" {
			continue
		}
		rows, err := pool.Query(ctx, stmt)
		if err != nil {
			t.Fatalf("%v\n%s", err, stmt)
		}
		for rows.Next() {
			vals, err := rows.Values()
			if err != nil {
				t.Fatal(err)
			}
			if strings.Contains(stmt, "akun_ai") && vals[0] == "T-0001" {
				found = true
			}
		}
		if err := rows.Err(); err != nil {
			t.Fatalf("%v\n%s", err, stmt)
		}
		rows.Close()
	}
	if !found {
		t.Error("laporan PIC akun layanan tidak menemukan T-0001")
	}
}

func stripComments(s string) string {
	var out []string
	for _, l := range strings.Split(s, "\n") {
		if !strings.HasPrefix(strings.TrimSpace(l), "--") {
			out = append(out, l)
		}
	}
	return strings.Join(out, "\n")
}
