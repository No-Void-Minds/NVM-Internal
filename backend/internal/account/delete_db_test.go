package account

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"nvm-internal/internal/access"
	"nvm-internal/internal/testdb"
)

// Revisi 66 (docs/hapus.md): hapus akun dan divisi nonaktif dengan penanda, pagar level, akun layanan, ketik ulang.
func TestHapusAkun(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	mk := f.marketing
	manajer := testdb.User(t, f.pool, "manajer.a", "manager", mk, true)
	staf := testdb.User(t, f.pool, "staf.a", "staff", mk, false)
	stafAktif := testdb.User(t, f.pool, "staf.b", "staff", mk, true)
	admin2 := testdb.User(t, f.pool, "admin.b", "admin", 0, false)
	ai := testdb.User(t, f.pool, "cocom", "manager", mk, false)
	if _, err := f.pool.Exec(ctx, `UPDATE users SET is_service = true, division_id = NULL WHERE id = $1`, ai); err != nil {
		t.Fatal(err)
	}
	asManajer := Actor{ID: manajer, Role: access.RoleManager, Division: &mk}
	asAI := Actor{ID: ai, Role: access.RoleManager, Service: true}

	var ve *ValidationError
	if err := f.svc.Delete(ctx, asManajer, stafAktif, "staf.b"); !errors.As(err, &ve) {
		t.Fatalf("akun aktif: err %v, mau ValidationError", err)
	}
	if err := f.svc.Delete(ctx, asManajer, admin2, "admin.b"); !errors.Is(err, ErrNotManageable) {
		t.Fatalf("Manajer ke Admin: err %v, mau ErrNotManageable", err)
	}
	if err := f.svc.Delete(ctx, f.actor(), ai, "cocom"); !errors.As(err, &ve) {
		t.Fatalf("akun layanan: err %v, mau ValidationError", err)
	}
	if err := f.svc.Delete(ctx, asAI, staf, "staf.a"); !errors.Is(err, ErrServiceNoDelete) {
		t.Fatalf("akun layanan menghapus: err %v, mau ErrServiceNoDelete", err)
	}
	if err := f.svc.Delete(ctx, asManajer, staf, "staf.x"); !errors.As(err, &ve) || ve.Field != "confirm" {
		t.Fatalf("ketik ulang salah: err %v, mau ValidationError di confirm", err)
	}
	if err := f.svc.Delete(ctx, asManajer, staf, " STAF.A "); err != nil {
		t.Fatal(err)
	}
	if name := scalar[string](t, f.pool, `SELECT name FROM users WHERE id = $1`, staf); name != "staf.a (dihapus)" {
		t.Fatalf("nama sesudah dihapus %q", name)
	}
	if n := scalar[int](t, f.pool, `SELECT count(*)::int FROM audit_logs WHERE action = 'user_deleted' AND entity_id = $1
		AND old_value->>'username' = 'staf.a'`, fmt.Sprint(staf)); n != 1 {
		t.Fatalf("audit user_deleted %d, mau 1", n)
	}
	// Sesudah dihapus akun tidak ditemukan untuk aksi apa pun, termasuk mengaktifkan dan menghapus lagi.
	if err := f.svc.SetActive(ctx, asManajer, staf, true); !errors.Is(err, ErrNotFound) {
		t.Fatalf("aktifkan akun terhapus: err %v, mau ErrNotFound", err)
	}
	if err := f.svc.Delete(ctx, asManajer, staf, "staf.a"); !errors.Is(err, ErrNotFound) {
		t.Fatalf("hapus dua kali: err %v, mau ErrNotFound", err)
	}
	users, err := f.svc.List(ctx)
	if err != nil {
		t.Fatal(err)
	}
	for _, u := range users {
		if u.ID == staf {
			t.Fatal("akun terhapus masih ada di daftar Pengguna")
		}
	}
	// Username akun terhapus tidak bisa dipakai lagi.
	if _, err := f.svc.Create(ctx, f.actor(), CreateInput{Name: "Baru", Username: "staf.a", Role: access.RoleStaff,
		Division: &mk, Password: "sementara123"}); !errors.Is(err, ErrUsernameTaken) {
		t.Fatalf("username akun terhapus: err %v, mau ErrUsernameTaken", err)
	}
	if _, err := f.svc.Create(ctx, f.actor(), CreateInput{Name: "Budi (dihapus)", Username: "budi", Role: access.RoleStaff,
		Division: &mk, Password: "sementara123"}); !errors.As(err, &ve) {
		t.Fatalf("nama bertanda dihapus: err %v, mau ValidationError", err)
	}
}

func TestHapusDivisi(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	lama := testdb.Division(t, f.pool, "Lama", false)
	aktif := testdb.Division(t, f.pool, "Aktif", true)
	staf := testdb.User(t, f.pool, "staf.lama", "staff", lama, false)
	if _, err := f.pool.Exec(ctx, `INSERT INTO labels (raw_name, color, division_id) VALUES ('Promo', '#E6E1D7', $1)`, lama); err != nil {
		t.Fatal(err)
	}
	var ve *ValidationError
	if err := f.svc.DeleteDivision(ctx, f.actor(), aktif, "Aktif"); !errors.As(err, &ve) {
		t.Fatalf("divisi aktif: err %v, mau ValidationError", err)
	}
	if err := f.svc.DeleteDivision(ctx, f.actor(), lama, "lama"); !errors.As(err, &ve) || ve.Field != "confirm" {
		t.Fatalf("ketik ulang beda huruf: err %v, mau ValidationError di confirm", err)
	}
	// Akun nonaktif yang belum dihapus tetap menghalangi.
	if err := f.svc.DeleteDivision(ctx, f.actor(), lama, "Lama"); !errors.As(err, &ve) {
		t.Fatalf("divisi berakun: err %v, mau ValidationError", err)
	}
	if err := f.svc.Delete(ctx, f.actor(), staf, "staf.lama"); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO tasks (title, urgency, division_id, requested_by) VALUES ('Poster', 'low', $1, $2)`,
		lama, f.admin); err != nil {
		t.Fatal(err)
	}
	if err := f.svc.DeleteDivision(ctx, f.actor(), lama, "Lama"); !errors.As(err, &ve) {
		t.Fatalf("divisi dengan task berjalan: err %v, mau ValidationError", err)
	}
	if _, err := f.pool.Exec(ctx, `UPDATE tasks SET status = 'completed', solved_date = current_date`); err != nil {
		t.Fatal(err)
	}
	if err := f.svc.DeleteDivision(ctx, Actor{ID: f.admin, Role: access.RoleManager, Service: true}, lama, "Lama"); !errors.Is(err, ErrServiceNoDelete) {
		t.Fatalf("akun layanan: err %v, mau ErrServiceNoDelete", err)
	}
	if err := f.svc.DeleteDivision(ctx, f.actor(), lama, "Lama"); err != nil {
		t.Fatal(err)
	}
	if n := scalar[int](t, f.pool, `SELECT count(*)::int FROM labels WHERE division_id = $1 AND deleted_at IS NOT NULL AND name = 'Promo (dihapus)'`, lama); n != 1 {
		t.Fatalf("label divisi ikut terhapus: %d, mau 1", n)
	}
	if n := scalar[int](t, f.pool, `SELECT count(*)::int FROM audit_logs WHERE action IN ('division_deleted', 'label_deleted')`); n != 2 {
		t.Fatalf("audit hapus divisi dan label: %d, mau 2", n)
	}
	// Nama divisi terhapus boleh dipakai lagi.
	if _, err := f.svc.CreateDivision(ctx, f.actor(), "Lama"); err != nil {
		t.Fatalf("nama divisi terhapus dipakai lagi: %v", err)
	}
	rows, err := f.svc.ListDivisions(ctx)
	if err != nil {
		t.Fatal(err)
	}
	var deleted int
	for _, r := range rows {
		if r.Deleted {
			deleted++
			if r.Name != "Lama (dihapus)" {
				t.Fatalf("nama divisi terhapus di daftar %q", r.Name)
			}
		}
	}
	if deleted != 1 {
		t.Fatalf("divisi terhapus di GET /divisions: %d, mau 1 (untuk terjemahan audit)", deleted)
	}
	if err := f.svc.RenameDivision(ctx, f.actor(), lama, "Baru"); !errors.Is(err, ErrDivisionNotFound) {
		t.Fatalf("ganti nama divisi terhapus: err %v, mau ErrDivisionNotFound", err)
	}
}
