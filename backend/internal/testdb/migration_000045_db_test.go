package testdb

import (
	"context"
	"slices"
	"strconv"
	"strings"
	"testing"
)

// Revisi 78: naik 000045 mengganti nama divisi Direksi jadi Creative Marketing dan mengisi daftar lihatnya dengan
// semua divisi biasa yang aktif; turun mengembalikan nama, mengubah Sekretaris jadi Direksi nonaktif, dan membuang
// daftar lihat; naik ulang memulihkan Sekretaris. Diuji turun, naik, turun, naik di transaksi yang di-rollback.
func TestTurunNaik000045(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	mkt := Division(t, pool, "Marketing", true)
	kr := Division(t, pool, "Creative", true)
	old := Division(t, pool, "Lama", false)
	dir := DireksiDivision(t, pool)
	boss := User(t, pool, "direksi.a", "direksi", dir, true)
	sek := User(t, pool, "sek.a", "sekretaris", dir, true)
	sekOff := User(t, pool, "sek.b", "sekretaris", dir, false)
	DireksiSees(t, pool, dir, mkt)

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `DELETE FROM org_migration_backup WHERE col LIKE 'r78%'`); err != nil {
		t.Fatal(err)
	}
	user := func(id int64) (role string, active bool, division int64) {
		t.Helper()
		if err := tx.QueryRow(ctx, `SELECT role, is_active, division_id FROM users WHERE id = $1`, id).
			Scan(&role, &active, &division); err != nil {
			t.Fatal(err)
		}
		return
	}
	name := func() (n string) {
		t.Helper()
		if err := tx.QueryRow(ctx, `SELECT raw_name FROM divisions WHERE id = $1`, dir).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return
	}
	refused := func(label, sql, msg string) {
		t.Helper()
		sp, err := tx.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = sp.Rollback(ctx) }()
		if _, err := sp.Exec(ctx, sql); err != nil {
			t.Fatal(err)
		}
		if _, err := sp.Exec(ctx, downSQL(t, "000045_sekretaris_divisi_direksi.down.sql")); err == nil ||
			!strings.Contains(err.Error(), msg) {
			t.Errorf("turun dengan %s: %v", label, err)
		}
	}
	// Turun berhenti dengan pesan yang bisa ditindaklanjuti selama ada dua divisi direksi atau divisinya nonaktif.
	refused("dua divisi direksi", `INSERT INTO divisions (raw_name, is_direksi) VALUES ('Direksi Dua', true)`,
		"2 divisi direksi")
	refused("divisi direksi nonaktif", `UPDATE divisions SET is_active = false WHERE id = `+itoa(dir), "nonaktif")

	for round := 1; round <= 2; round++ {
		if _, err := tx.Exec(ctx, downSQL(t, "000045_sekretaris_divisi_direksi.down.sql")); err != nil {
			t.Fatalf("turun %d: %v", round, err)
		}
		for _, id := range []int64{sek, sekOff} {
			if role, active, _ := user(id); role != "direksi" || active {
				t.Errorf("turun %d: Sekretaris %d jadi %s aktif %v, mau Direksi nonaktif", round, id, role, active)
			}
		}
		if role, active, d := user(boss); role != "direksi" || !active || d != dir {
			t.Errorf("turun %d: Direksi lama berubah %s %v %d", round, role, active, d)
		}
		if round == 2 && name() != "Direksi" {
			t.Errorf("turun %d: nama divisi %q, mau Direksi", round, name())
		}
		var views bool
		if err := tx.QueryRow(ctx, `SELECT to_regclass('direksi_views') IS NOT NULL`).Scan(&views); err != nil || views {
			t.Fatalf("turun %d: direksi_views masih ada %v", round, err)
		}

		if _, err := tx.Exec(ctx, downSQL(t, "000045_sekretaris_divisi_direksi.up.sql")); err != nil {
			t.Fatalf("naik %d: %v", round, err)
		}
		if name() != "Creative Marketing" {
			t.Errorf("naik %d: nama divisi %q, mau Creative Marketing", round, name())
		}
		if role, active, d := user(sek); role != "sekretaris" || !active || d != dir {
			t.Errorf("naik %d: Sekretaris aktif jadi %s %v %d", round, role, active, d)
		}
		if role, active, _ := user(sekOff); role != "sekretaris" || active {
			t.Errorf("naik %d: Sekretaris nonaktif jadi %s %v", round, role, active)
		}
		if role, active, d := user(boss); role != "direksi" || !active || d != dir {
			t.Errorf("naik %d: Direksi lama berubah %s %v %d", round, role, active, d)
		}
		var seen []int64
		rows, err := tx.Query(ctx, `SELECT division_id FROM direksi_views WHERE direksi_id = $1 ORDER BY 1`, dir)
		if err != nil {
			t.Fatal(err)
		}
		for rows.Next() {
			var id int64
			if err := rows.Scan(&id); err != nil {
				t.Fatal(err)
			}
			seen = append(seen, id)
		}
		rows.Close()
		// Semua divisi biasa yang aktif saat migrasi masuk; divisi nonaktif tidak.
		if !slices.Equal(seen, []int64{mkt, kr}) || slices.Contains(seen, old) {
			t.Errorf("naik %d: daftar lihat %v, mau [%d %d]", round, seen, mkt, kr)
		}
	}

	// Aturan baru di database: Sekretaris dan Direksi di divisi direksi mana pun, Staf tidak.
	second := int64(0)
	if err := tx.QueryRow(ctx, `INSERT INTO divisions (raw_name, is_direksi) VALUES ('Direksi Dua', true) RETURNING id`).
		Scan(&second); err != nil {
		t.Fatalf("divisi direksi kedua ditolak: %v", err)
	}
	if _, err := tx.Exec(ctx, `UPDATE users SET division_id = $2 WHERE id = $1`, sek, second); err != nil {
		t.Errorf("Sekretaris ke divisi direksi kedua ditolak: %v", err)
	}
	for _, r := range []struct{ name, sql string }{
		{"Sekretaris ke Marketing", `UPDATE users SET division_id = ` + itoa(mkt) + ` WHERE id = ` + itoa(sek)},
		{"Staf ke divisi direksi", `INSERT INTO users (raw_name, username, password_hash, role, division_id)
			VALUES ('x', 'x', 'x', 'staff', ` + itoa(second) + `)`},
		{"daftar lihat ke dirinya", `INSERT INTO direksi_views (direksi_id, division_id) VALUES (` + itoa(dir) + `, ` + itoa(dir) + `)`},
		{"peran tidak dikenal", `UPDATE users SET role = 'bos' WHERE id = ` + itoa(boss)},
	} {
		sp, err := tx.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := sp.Exec(ctx, r.sql); err == nil {
			t.Errorf("%s diterima database", r.name)
		}
		_ = sp.Rollback(ctx)
	}
}

func itoa(id int64) string { return strconv.FormatInt(id, 10) }
