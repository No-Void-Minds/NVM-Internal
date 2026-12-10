package testdb

import (
	"context"
	"testing"
)

// Revisi 66: turun 000037 mengembalikan kolom name biasa dengan data terhapus bertanda dan nama kembar dipisah id,
// lalu naik lagi. Semua di dalam transaksi yang di-rollback.
func TestTurunNaik000037(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	admin := User(t, pool, "admin.a", "admin", 0, true)
	lama := Division(t, pool, "Lama", false)
	staf := User(t, pool, "staf.a", "staff", lama, false)
	if _, err := pool.Exec(ctx, `UPDATE users SET deleted_at = now(), deleted_by = $1 WHERE id = $2`, admin, staf); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `UPDATE divisions SET deleted_at = now(), deleted_by = $1 WHERE id = $2`, admin, lama); err != nil {
		t.Fatal(err)
	}
	// Nama divisi yang dihapus dipakai lagi; turun harus tetap bisa membuat indeks unik penuh.
	Division(t, pool, "Lama", true)

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	name := func(sql string, id int64) (s string) {
		t.Helper()
		if err := tx.QueryRow(ctx, sql, id).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	if _, err := tx.Exec(ctx, downSQL(t, "000037_hapus_nonaktif.down.sql")); err != nil {
		t.Fatalf("turun: %v", err)
	}
	if got := name(`SELECT name FROM users WHERE id = $1`, staf); got != "staf.a (dihapus)" {
		t.Fatalf("akun sesudah turun %q", got)
	}
	if got, want := name(`SELECT name FROM divisions WHERE id = $1`, lama), "Lama (dihapus "; len(got) < len(want) || got[:len(want)] != want {
		t.Fatalf("divisi sesudah turun %q", got)
	}
	// Teks query sesudah naik dibuat berbeda: rencana yang di-cache pgx sebelum skema berubah tidak boleh dipakai.
	if _, err := tx.Exec(ctx, downSQL(t, "000037_hapus_nonaktif.up.sql")); err != nil {
		t.Fatalf("naik lagi: %v", err)
	}
	if got := name(`SELECT u.name FROM users u WHERE u.id = $1`, admin); got != "admin.a" {
		t.Fatalf("akun hidup sesudah naik %q", got)
	}
}
