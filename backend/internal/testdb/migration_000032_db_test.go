package testdb

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
)

// downSQL membaca migrasi turun tanpa BEGIN dan COMMIT-nya, supaya bisa dijalankan di transaksi test yang
// di-rollback.
func downSQL(t *testing.T, name string) string {
	t.Helper()
	b, err := os.ReadFile("../../migrations/" + name)
	if err != nil {
		t.Fatal(err)
	}
	var out []string
	for _, l := range strings.Split(string(b), "\n") {
		if s := strings.TrimSpace(l); s != "BEGIN;" && s != "COMMIT;" {
			out = append(out, l)
		}
	}
	return strings.Join(out, "\n")
}

// Revisi 63: jalur turun 000032 dibuktikan di DB bersih tanpa menghapus data, karena seluruhnya di-rollback.
func TestTurun000032(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	commerce := Division(t, pool, "Commerce", true)
	marketing := Division(t, pool, "Marketing", true)
	admin := User(t, pool, "admin.t", "admin", 0, true)
	staf := User(t, pool, "staf.t", "staff", marketing, true)
	ai := User(t, pool, "cocom.t", "manager", marketing, true)
	if _, err := pool.Exec(ctx, `UPDATE users SET is_service = true WHERE id = $1`, ai); err != nil {
		t.Fatal(err)
	}
	down := downSQL(t, "000032_org_roles.down.sql")

	run := func(prepare func(tx pgx.Tx), check func(tx pgx.Tx, err error)) {
		t.Helper()
		tx, err := pool.Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer func() { _ = tx.Rollback(ctx) }()
		// Cadangan sisa migrasi naik di DB test bisa menunjuk id akun test ini; diganti di dalam transaksi.
		if _, err := tx.Exec(ctx, `DELETE FROM org_migration_backup`); err != nil {
			t.Fatal(err)
		}
		// Turun berurutan seperti migrate down: 000045 (revisi 78) lalu 000042 (revisi 73), yang melepas trigger di
		// kolom role dan mengembalikan akun layanan tanpa divisi.
		if _, err := tx.Exec(ctx, downSQL(t, "000045_sekretaris_divisi_direksi.down.sql")); err != nil {
			t.Fatal(err)
		}
		if _, err := tx.Exec(ctx, downSQL(t, "000042_divisi_direksi.down.sql")); err != nil {
			t.Fatal(err)
		}
		prepare(tx)
		_, err = tx.Exec(ctx, down)
		check(tx, err)
	}

	// Bersih: Admin kembali ke divisi cadangannya, akun layanan tanpa cadangan ke divisi aktif dengan id terkecil.
	run(func(tx pgx.Tx) {
		if _, err := tx.Exec(ctx, `INSERT INTO org_migration_backup (tbl, row_id, col, old)
			VALUES ('users', $1::bigint::text, 'division_id', $2::bigint::text)`, admin, marketing); err != nil {
			t.Fatal(err)
		}
	}, func(tx pgx.Tx, err error) {
		if err != nil {
			t.Fatalf("turun di DB bersih: %v", err)
		}
		var typ string
		var nullable bool
		var backup *string
		if err := tx.QueryRow(ctx, `SELECT format_type(a.atttypid, a.atttypmod), NOT a.attnotnull,
			to_regclass('org_migration_backup')::text
			FROM pg_attribute a WHERE a.attrelid = 'users'::regclass AND a.attname = 'division_id'`).Scan(&typ, &nullable, &backup); err != nil {
			t.Fatal(err)
		}
		if nullable || backup != nil {
			t.Errorf("division_id masih boleh NULL (%v) atau tabel cadangan masih ada (%v)", nullable, backup)
		}
		if err := tx.QueryRow(ctx, `SELECT pg_typeof(role)::text FROM users WHERE id = $1`, staf).Scan(&typ); err != nil || typ != "user_role" {
			t.Errorf("tipe role sesudah turun: %q err %v", typ, err)
		}
		for id, want := range map[int64]int64{admin: marketing, ai: commerce, staf: marketing} {
			var got int64
			if err := tx.QueryRow(ctx, `SELECT division_id FROM users WHERE id = $1`, id).Scan(&got); err != nil || got != want {
				t.Errorf("divisi akun %d sesudah turun: %d, mau %d (err %v)", id, got, want, err)
			}
		}
	})

	// Rollback mengembalikan skema 000032 utuh.
	var typ string
	if err := pool.QueryRow(ctx, `SELECT pg_typeof(role)::text FROM users WHERE id = $1`, admin).Scan(&typ); err != nil || typ != "character varying" {
		t.Fatalf("sesudah rollback tipe role %q err %v", typ, err)
	}

	// Pagar: ada akun SPV atau Direksi, turun ditolak dan tidak mengubah apa pun.
	for _, role := range []string{"spv", "direksi"} {
		run(func(tx pgx.Tx) {
			if _, err := tx.Exec(ctx, `UPDATE users SET role = $1::varchar, division_id = CASE WHEN $1::varchar = 'spv' THEN division_id END
				WHERE id = $2`, role, staf); err != nil {
				t.Fatal(err)
			}
		}, func(_ pgx.Tx, err error) {
			if err == nil || !strings.Contains(err.Error(), "Direksi atau SPV") {
				t.Errorf("turun dengan akun %s: %v, mau ditolak pagar", role, err)
			}
		})
	}
}
