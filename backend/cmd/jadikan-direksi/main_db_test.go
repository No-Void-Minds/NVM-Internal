package main

import (
	"bytes"
	"context"
	"errors"
	"strings"
	"testing"

	"nvm-internal/internal/testdb"
)

func TestJadikanDireksiPertama(t *testing.T) {
	pool := testdb.Pool(t)
	ctx := context.Background()
	div := testdb.Division(t, pool, "Commerce", true)
	direksiDiv := testdb.DireksiDivision(t, pool)
	testdb.User(t, pool, "manajer.c", "manager", div, true)
	testdb.User(t, pool, "nonaktif.c", "staff", div, false)
	svc := testdb.User(t, pool, "cocom", "manager", div, true)
	if _, err := pool.Exec(ctx, `UPDATE users SET is_service = true WHERE id = $1`, svc); err != nil {
		t.Fatal(err)
	}
	run := func(user, answer string) (string, error) {
		var out bytes.Buffer
		err := promote(ctx, pool, user, strings.NewReader(answer), &out)
		return out.String(), err
	}

	for _, tc := range []struct{ user, want string }{
		{"tidak.ada", "tidak ditemukan"},
		{"nonaktif.c", "nonaktif"},
		{"cocom", "akun layanan"},
	} {
		if _, err := run(tc.user, "ya\n"); err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Fatalf("%s: dapat %v, mau galat berisi %q", tc.user, err, tc.want)
		}
	}
	// Jawaban selain "ya" tidak menulis apa pun, tetapi ringkasan sudah tampil.
	out, err := run("MANAJER.C", "tidak\n")
	if !errors.Is(err, errCancelled) || !strings.Contains(out, "Menjadi   : Direksi") {
		t.Fatalf("batal: %v, keluaran %q", err, out)
	}
	var role string
	_ = pool.QueryRow(ctx, `SELECT role FROM users WHERE username = 'manajer.c'`).Scan(&role)
	if role != "manager" {
		t.Fatalf("batal tetap menulis: peran %s", role)
	}

	if _, err := run("manajer.c", "ya\n"); err != nil {
		t.Fatalf("menjadikan Direksi: %v", err)
	}
	var division *int64
	var n int
	_ = pool.QueryRow(ctx, `SELECT role, division_id FROM users WHERE username = 'manajer.c'`).Scan(&role, &division)
	_ = pool.QueryRow(ctx, `SELECT count(*) FROM audit_logs WHERE action = 'user_updated' AND user_id IS NULL
		AND new_value->>'role' = 'direksi' AND old_value->>'role' = 'manager'`).Scan(&n)
	// Revisi 73: Direksi masuk divisi Direksi.
	if role != "direksi" || division == nil || *division != direksiDiv || n != 1 {
		t.Fatalf("sesudah: peran %s divisi %v audit %d", role, division, n)
	}
	// Direksi kedua lewat aplikasi, bukan perintah ini.
	testdb.User(t, pool, "staf.c", "staff", div, true)
	if _, err := run("staf.c", "ya\n"); err == nil || !strings.Contains(err.Error(), "sudah ada Direksi aktif") {
		t.Fatalf("Direksi kedua: %v", err)
	}
}
