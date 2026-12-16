package account

import (
	"context"
	"errors"
	"fmt"
	"testing"

	"nvm-internal/internal/access"
	"nvm-internal/internal/testdb"
)

// Revisi 63: aturan level di servis account (tabel lengkapnya di access_test.go). Test ini memastikan setiap aksi
// memakai aturan itu dan menyimpan divisi sesuai peran.
func TestAturanLevelAkun(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	mk := f.marketing
	commerce := testdb.Division(t, f.pool, "Commerce", true)
	direksi := testdb.User(t, f.pool, "direksi.a", "direksi", 0, true)
	direksiDiv := testdb.DireksiDivision(t, f.pool)
	admin2 := testdb.User(t, f.pool, "admin.b", "admin", 0, true)
	manajer := testdb.User(t, f.pool, "manajer.a", "manager", mk, true)
	manajer2 := testdb.User(t, f.pool, "manajer.b", "manager", mk, true)
	spv := testdb.User(t, f.pool, "spv.a", "spv", mk, true)
	staf := testdb.User(t, f.pool, "staf.a", "staff", mk, true)
	ai := testdb.User(t, f.pool, "cocom", "manager", mk, true)
	if _, err := f.pool.Exec(ctx, `UPDATE users SET is_service = true WHERE id = $1`, ai); err != nil {
		t.Fatal(err)
	}
	asDireksi := Actor{ID: direksi, Role: access.RoleDireksi, Division: &direksiDiv}
	asAdmin := f.actor()
	asManajer := Actor{ID: manajer, Role: access.RoleManager, Division: &mk}
	asAI := Actor{ID: ai, Role: access.RoleManager, Service: true}

	// Nonaktif sebagai wakil semua aksi kelola: boleh hanya terhadap level di bawah.
	for _, tc := range []struct {
		name   string
		actor  Actor
		target int64
		want   error
	}{
		{"Admin ke Admin", asAdmin, admin2, ErrNotManageable},
		{"Admin ke Direksi", asAdmin, direksi, ErrNotManageable},
		{"Manajer ke Manajer", asManajer, manajer2, ErrNotManageable},
		{"Manajer ke Admin", asManajer, f.admin, ErrNotManageable},
		{"AI ke Manajer", asAI, manajer2, ErrNotManageable},
		{"AI ke Admin", asAI, f.admin, ErrNotManageable},
		{"Manajer ke dirinya", asManajer, manajer, ErrSelf},
		{"Direksi ke dirinya", asDireksi, direksi, ErrSelf},
		{"Manajer ke SPV", asManajer, spv, nil},
		{"AI ke Staf", asAI, staf, ErrNotManageable},
		{"Admin ke AI", asAdmin, ai, nil},
		{"Direksi ke Admin", asDireksi, admin2, nil},
	} {
		err := f.svc.SetActive(ctx, tc.actor, tc.target, false)
		if !errors.Is(err, tc.want) {
			t.Errorf("%s: err %v, mau %v", tc.name, err, tc.want)
		}
		if err == nil {
			if err := f.svc.SetActive(ctx, tc.actor, tc.target, true); err != nil {
				t.Errorf("%s mengaktifkan lagi: %v", tc.name, err)
			}
		}
	}
	if err := f.svc.ResetPassword(ctx, asManajer, manajer2, "sementara1"); !errors.Is(err, ErrNotManageable) {
		t.Errorf("reset password Manajer lain: %v", err)
	}
	if err := f.svc.RevokeSessions(ctx, asAI, f.admin); !errors.Is(err, ErrNotManageable) {
		t.Errorf("AI cabut sesi Admin: %v", err)
	}

	// Membuat dan memberi peran: tidak setara atau di atas pelaku, kecuali Direksi memberi Direksi.
	create := func(a Actor, user string, role access.Role) error {
		_, err := f.svc.Create(ctx, a, CreateInput{Name: user, Username: user, Role: role, Division: &mk, Password: "sementara1"})
		return err
	}
	if err := create(asManajer, "manajer.c", access.RoleManager); !errors.Is(err, ErrRoleNotAllowed) {
		t.Errorf("Manajer membuat Manajer: %v", err)
	}
	if err := create(asAdmin, "direksi.x", access.RoleDireksi); !errors.Is(err, ErrRoleNotAllowed) {
		t.Errorf("Admin membuat Direksi: %v", err)
	}
	if err := create(asManajer, "spv.b", access.RoleSPV); err != nil {
		t.Errorf("Manajer membuat SPV: %v", err)
	}
	if err := create(asDireksi, "direksi.b", access.RoleDireksi); err != nil {
		t.Errorf("Direksi membuat Direksi: %v", err)
	}
	// Divisi mengikuti peran (revisi 73): Direksi selalu di divisi Direksi walau form mengirim divisi lain; SPV tanpa
	// divisi ditolak; Staf tidak bisa dimasukkan ke divisi Direksi.
	if n := scalar[int](t, f.pool, `SELECT count(*) FROM users WHERE username = 'direksi.b' AND division_id = $1`, direksiDiv); n != 1 {
		t.Errorf("Direksi baru tidak di divisi Direksi")
	}
	_, err0 := f.svc.Create(ctx, asDireksi, CreateInput{Name: "Staf D", Username: "staf.d", Role: access.RoleStaff,
		Password: "sementara1", Division: &direksiDiv})
	var ve0 *ValidationError
	if !errors.As(err0, &ve0) || ve0.Field != "division_id" {
		t.Errorf("Staf di divisi Direksi: %v", err0)
	}
	_, err := f.svc.Create(ctx, asManajer, CreateInput{Name: "SPV C", Username: "spv.c", Role: access.RoleSPV, Password: "sementara1"})
	var ve *ValidationError
	if !errors.As(err, &ve) || ve.Field != "division_id" {
		t.Errorf("SPV tanpa divisi: %v", err)
	}
	if _, err := f.svc.Update(ctx, asManajer, staf, UpdateInput{Name: "Staf A", Role: access.RoleManager, Division: &mk}); !errors.Is(err, ErrRoleNotAllowed) {
		t.Errorf("Manajer menaikkan Staf ke Manajer: %v", err)
	}
	// scope menandai peran atau divisi berubah: handler menutup koneksi WebSocket akun itu (revisi 63 O4).
	if scope, err := f.svc.Update(ctx, asManajer, staf, UpdateInput{Name: "Staf A", Role: access.RoleSPV, Division: &mk}); err != nil || !scope {
		t.Errorf("Manajer menaikkan Staf ke SPV: scope %v, %v", scope, err)
	}
	if scope, err := f.svc.Update(ctx, asManajer, staf, UpdateInput{Name: "Staf B", Role: access.RoleSPV, Division: &mk}); err != nil || scope {
		t.Errorf("ganti nama saja: scope %v, %v", scope, err)
	}

	// Penanda layanan: akun layanan ditolak; mematikan menuntut peran yang boleh diberikan dan divisinya.
	if err := f.svc.SetService(ctx, asAI, staf, true, ServiceOff{}); !errors.Is(err, ErrServiceNoSet) {
		t.Errorf("AI menyalakan penanda: %v", err)
	}
	if err := f.svc.SetService(ctx, asManajer, spv, true, ServiceOff{}); err != nil {
		t.Fatalf("Manajer menyalakan penanda SPV: %v", err)
	}
	if n := scalar[int](t, f.pool, `SELECT count(*) FROM users WHERE id = $1 AND is_service AND role = 'manager' AND division_id = $2`, spv, commerce); n != 1 {
		t.Errorf("akun layanan baru tidak di Commerce atau bukan Manajer")
	}
	if err := f.svc.SetService(ctx, asManajer, spv, false, ServiceOff{Role: access.RoleManager, Division: &mk}); !errors.Is(err, ErrRoleNotAllowed) {
		t.Errorf("Manajer mematikan penanda menjadi Manajer: %v", err)
	}
	if err := f.svc.SetService(ctx, asManajer, spv, false, ServiceOff{Role: access.RoleSPV}); err == nil {
		t.Errorf("mematikan penanda tanpa divisi diterima")
	}
	if err := f.svc.SetService(ctx, asManajer, spv, false, ServiceOff{Role: access.RoleSPV, Division: &mk}); err != nil {
		t.Errorf("Manajer mematikan penanda menjadi SPV: %v", err)
	}
	if n := scalar[int](t, f.pool, `SELECT count(*) FROM audit_logs WHERE user_id = $1 AND entity_id = $2
		AND action IN ('user_service_on', 'user_service_off')`, manajer, fmt.Sprint(spv)); n != 2 {
		t.Errorf("audit penanda oleh Manajer: %d, mau 2", n)
	}
}
