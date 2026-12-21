package testdb

import (
	"context"
	"strings"
	"testing"
)

// Revisi 73: naik 000042 memindah Direksi ke divisi Direksi dan akun AI ke Commerce; turun mengembalikan keduanya
// tanpa divisi dan membiarkan divisi Direksi sebagai divisi biasa, lalu naik lagi memakai baris yang sama. Diuji
// turun, naik, turun, naik di transaksi yang di-rollback.
func TestTurunNaik000042(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	mkt := Division(t, pool, "Marketing", true)
	commerce := Division(t, pool, "Commerce", true)
	direksi := User(t, pool, "direksi.a", "direksi", 0, true)
	ai := User(t, pool, "cocom", "manager", mkt, true)
	staf := User(t, pool, "staf.m", "staff", mkt, true)
	div := DireksiDivision(t, pool)
	if _, err := pool.Exec(ctx, `UPDATE users SET is_service = true, division_id = $2 WHERE id = $1`, ai, commerce); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO timeline_events (category, title, start_date, division_id, scope, created_by,
		updated_by) VALUES ('launching', 'Rilis', '2026-12-20', $1, 'semua', $2, $2)`, div, direksi); err != nil {
		t.Fatal(err)
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// Skema dibawa ke 000044 dulu, seperti migrate down dari versi terbaru.
	if _, err := tx.Exec(ctx, downSQL(t, "000045_sekretaris_divisi_direksi.down.sql")); err != nil {
		t.Fatal(err)
	}
	divisionOf := func(id int64) (d *int64) {
		t.Helper()
		if err := tx.QueryRow(ctx, `SELECT division_id FROM users WHERE id = $1`, id).Scan(&d); err != nil {
			t.Fatal(err)
		}
		return d
	}
	for round := 1; round <= 2; round++ {
		if _, err := tx.Exec(ctx, downSQL(t, "000042_divisi_direksi.down.sql")); err != nil {
			t.Fatalf("turun %d: %v", round, err)
		}
		if divisionOf(direksi) != nil || divisionOf(ai) != nil {
			t.Fatalf("turun %d: Direksi dan akun AI harus tanpa divisi", round)
		}
		var events int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM timeline_events WHERE division_id = $1`, div).Scan(&events); err != nil || events != 1 {
			t.Fatalf("turun %d: jadwal divisi Direksi %d %v", round, events, err)
		}
		if _, err := tx.Exec(ctx, downSQL(t, "000042_divisi_direksi.up.sql")); err != nil {
			t.Fatalf("naik %d: %v", round, err)
		}
		if d := divisionOf(direksi); d == nil || *d != div {
			t.Fatalf("naik %d: Direksi di divisi %v, mau %d", round, d, div)
		}
		if d := divisionOf(ai); d == nil || *d != commerce {
			t.Fatalf("naik %d: akun AI di divisi %v, mau Commerce %d", round, d, commerce)
		}
		if divisionOf(staf) == nil || *divisionOf(staf) != mkt {
			t.Fatalf("naik %d: divisi Staf berubah", round)
		}
	}

	// Aturan baru di database: Staf tidak masuk divisi Direksi, Direksi tidak keluar darinya, divisi Direksi tidak
	// bisa dinonaktifkan, dan kehadiran tidak bisa Seluruh divisi.
	reject := []struct{ name, sql string }{
		{"staf ke divisi Direksi", `UPDATE users SET division_id = (SELECT id FROM divisions WHERE is_direksi) WHERE username = 'staf.m'`},
		{"Direksi ke Marketing", `UPDATE users SET division_id = (SELECT id FROM divisions WHERE raw_name = 'Marketing') WHERE username = 'direksi.a'`},
		{"Direksi tanpa divisi", `UPDATE users SET division_id = NULL WHERE username = 'direksi.a'`},
		{"nonaktifkan divisi Direksi", `UPDATE divisions SET is_active = false WHERE is_direksi`},
		{"kehadiran Seluruh divisi", `INSERT INTO timeline_events (category, start_date, user_id, absence_type, division_id, scope,
			created_by, updated_by) SELECT 'kehadiran', '2026-12-20', id, 'sakit', division_id, 'semua', id, id FROM users WHERE username = 'staf.m'`},
		{"divisi Direksi kedua", `INSERT INTO divisions (raw_name, is_direksi) VALUES ('Direksi Dua', true)`},
	}
	for _, r := range reject {
		sp, err := tx.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := sp.Exec(ctx, r.sql); err == nil {
			t.Errorf("%s diterima database", r.name)
		}
		_ = sp.Rollback(ctx)
	}

	// Nama Direksi yang dipakai divisi lain menghentikan naik dengan pesan yang bisa ditindaklanjuti.
	if _, err := tx.Exec(ctx, downSQL(t, "000042_divisi_direksi.down.sql")); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, `DELETE FROM org_migration_backup WHERE tbl = 'divisions' AND col = 'is_direksi'`); err != nil {
		t.Fatal(err)
	}
	_, err = tx.Exec(ctx, downSQL(t, "000042_divisi_direksi.up.sql"))
	if err == nil || !strings.Contains(err.Error(), "nama divisi Direksi sudah dipakai") {
		t.Fatalf("naik dengan nama Direksi terpakai: %v", err)
	}
}
