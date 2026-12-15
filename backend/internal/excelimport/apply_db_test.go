package excelimport

import (
	"context"
	"testing"
	"time"

	"nvm-internal/internal/testdb"
)

// Revisi 72: tautan deliverable dari Excel masuk ke daftar tautan sebagai item pertama, dan kolom lama ikut terisi
// untuk image :sebelum. Task tanpa tautan tidak mendapat baris.
func TestApplyDeliverableLink(t *testing.T) {
	pool := testdb.Pool(t)
	ctx := context.Background()
	mkt := testdb.Division(t, pool, "Marketing", true)
	staf := testdb.User(t, pool, "staf.m", "staff", mkt, true)
	link := "https://drive.google.com/hasil"
	base := Task{Sheet: "Marketing", Title: "Poster", Status: "requested", Urgency: "low", RequestedBy: staf,
		DivisionID: mkt, RequestDate: time.Date(2025, 1, 2, 0, 0, 0, 0, time.UTC)}
	withLink, without := base, base
	withLink.ID, withLink.Number, withLink.Line, withLink.Deliverable = "T-0001", 1, 2, &link
	without.ID, without.Number, without.Line = "T-0002", 2, 3
	if err := Apply(ctx, pool, []Task{withLink, without}); err != nil {
		t.Fatal(err)
	}
	var urls []string
	rows, err := pool.Query(ctx, `SELECT task_id || ' ' || url FROM task_deliverable_links ORDER BY id`)
	if err != nil {
		t.Fatal(err)
	}
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			t.Fatal(err)
		}
		urls = append(urls, s)
	}
	rows.Close()
	if len(urls) != 1 || urls[0] != "T-0001 "+link {
		t.Fatalf("daftar tautan %v, mau satu tautan T-0001", urls)
	}
	var col *string
	if err := pool.QueryRow(ctx, `SELECT deliverable_url FROM tasks WHERE id = 'T-0001'`).Scan(&col); err != nil || col == nil || *col != link {
		t.Fatalf("kolom lama %v err %v", col, err)
	}
}
