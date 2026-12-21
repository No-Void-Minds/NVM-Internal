package testdb

import (
	"context"
	"testing"
)

// Revisi 77: naik 000044 menambah dashboard_url dan mengisi Commerce dengan tautan Launcher; turun membuang kolomnya.
// Diuji turun, naik, turun, naik di transaksi yang di-rollback, dengan Commerce dan divisi lain.
func TestTurunNaik000044(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	mkt := Division(t, pool, "Marketing", true)
	com := Division(t, pool, "commerce", true)
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	url := func(id int64) (u string) {
		t.Helper()
		if err := tx.QueryRow(ctx, `SELECT dashboard_url FROM divisions WHERE id = $1`, id).Scan(&u); err != nil {
			t.Fatal(err)
		}
		return u
	}
	for round := 1; round <= 2; round++ {
		if _, err := tx.Exec(ctx, downSQL(t, "000044_dashboard_divisi.down.sql")); err != nil {
			t.Fatalf("turun %d: %v", round, err)
		}
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM information_schema.columns
			WHERE table_name = 'divisions' AND column_name = 'dashboard_url'`).Scan(&n); err != nil || n != 0 {
			t.Fatalf("turun %d: kolom masih ada (%d), err %v", round, n, err)
		}
		if _, err := tx.Exec(ctx, downSQL(t, "000044_dashboard_divisi.up.sql")); err != nil {
			t.Fatalf("naik %d: %v", round, err)
		}
		if u := url(com); u != "https://dash.novoidminds.xyz" {
			t.Fatalf("naik %d: Commerce %q, mau tautan Launcher", round, u)
		}
		if u := url(mkt); u != "" {
			t.Fatalf("naik %d: Marketing %q, mau kosong", round, u)
		}
		if _, err := tx.Exec(ctx, `UPDATE divisions SET dashboard_url = 'https://docs.google.com/x' WHERE id = $1`, mkt); err != nil {
			t.Fatalf("naik %d: isi Marketing: %v", round, err)
		}
	}
	// Terakhir, karena galat CHECK membatalkan transaksinya.
	if _, err := tx.Exec(ctx, `UPDATE divisions SET dashboard_url = 'javascript:alert(1)' WHERE id = $1`, mkt); err == nil {
		t.Fatal("tautan javascript diterima CHECK")
	}
}
