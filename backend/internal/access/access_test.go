package access

import (
	"fmt"
	"testing"
)

// Tabel ditulis ulang dari keputusan Rifky 2026-12-08 (docs/organisasi.md bagian 9 nomor 7), bukan disalin dari
// peta manages dan assigns, supaya test menangkap peta yang salah ketik.
var (
	people = []struct {
		name    string
		role    Role
		service bool
	}{
		{"direksi", RoleDireksi, false},
		{"admin", RoleAdmin, false},
		{"manajer", RoleManager, false},
		{"spv", RoleSPV, false},
		{"staf", RoleStaff, false},
		{"ai", RoleManager, true},
	}
	// pelaku > sasaran yang boleh dikelola.
	manageAllowed = map[string]bool{
		"direksi>direksi": true, "direksi>admin": true, "direksi>manajer": true, "direksi>spv": true,
		"direksi>staf": true, "direksi>ai": true,
		"admin>manajer": true, "admin>spv": true, "admin>staf": true, "admin>ai": true,
		"manajer>spv": true, "manajer>staf": true, "manajer>ai": true,
		"ai>spv": true, "ai>staf": true,
	}
	assignAllowed = map[string]bool{
		"direksi>direksi": true, "direksi>admin": true, "direksi>manager": true, "direksi>spv": true, "direksi>staff": true,
		"admin>manager": true, "admin>spv": true, "admin>staff": true,
		"manajer>spv": true, "manajer>staff": true,
		"ai>spv": true, "ai>staff": true,
	}
	// Penanda layanan: pelaku manusia yang mengelola kelas AI, terhadap sasaran yang boleh dikelolanya.
	serviceAllowed = map[string]bool{
		"direksi>direksi": true, "direksi>admin": true, "direksi>manajer": true, "direksi>spv": true,
		"direksi>staf": true, "direksi>ai": true,
		"admin>manajer": true, "admin>spv": true, "admin>staf": true, "admin>ai": true,
		"manajer>spv": true, "manajer>staf": true, "manajer>ai": true,
	}
)

func TestKelolaAkunSemuaPasangan(t *testing.T) {
	for i, a := range people {
		s := Subject{ID: int64(i + 1), Role: a.role, Service: a.service}
		for j, b := range people {
			target := Account{ID: int64(100 + j), Role: b.role, Service: b.service}
			key := a.name + ">" + b.name
			if got := CanManageAccount(s, target); got != manageAllowed[key] {
				t.Errorf("kelola %s: %v, mau %v", key, got, manageAllowed[key])
			}
			if got := CanSetService(s, target); got != serviceAllowed[key] {
				t.Errorf("penanda %s: %v, mau %v", key, got, serviceAllowed[key])
			}
		}
		for _, r := range Roles {
			key := fmt.Sprintf("%s>%s", a.name, r)
			if got := CanAssignRole(s, r); got != assignAllowed[key] {
				t.Errorf("beri peran %s: %v, mau %v", key, got, assignAllowed[key])
			}
		}
		// Akun sendiri tidak pernah dikelola lewat halaman Pengguna, termasuk oleh Direksi.
		if CanManageAccount(s, Account{ID: s.ID, Role: a.role, Service: a.service}) {
			t.Errorf("%s mengelola akunnya sendiri", a.name)
		}
		if CanSetService(s, Account{ID: s.ID, Role: a.role, Service: a.service}) {
			t.Errorf("%s mengubah penanda dirinya", a.name)
		}
		wantPage := a.name == "direksi" || a.name == "admin" || a.name == "manajer" || a.name == "ai"
		if ManagesAccounts(s) != wantPage {
			t.Errorf("halaman Pengguna %s: %v, mau %v", a.name, ManagesAccounts(s), wantPage)
		}
	}
}

func TestHalamanPerPeran(t *testing.T) {
	want := map[string][3]bool{ // audit, status, divisi
		"direksi": {true, true, true},
		"admin":   {true, true, true},
		"manajer": {true, false, true},
		"spv":     {false, false, false},
		"staf":    {false, false, false},
		"ai":      {true, true, true},
	}
	for _, p := range people {
		s := Subject{ID: 1, Role: p.role, Service: p.service}
		got := [3]bool{CanSeeAudit(s), CanSeeStatus(s), CanManageDivisions(s)}
		if got != want[p.name] {
			t.Errorf("%s: audit, status, divisi = %v, mau %v", p.name, got, want[p.name])
		}
	}
}

func TestUbahPerDivisi(t *testing.T) {
	d1, d2 := int64(1), int64(2)
	type rel struct {
		name string
		div  *int64
	}
	rels := []rel{{"sama", &d1}, {"lain", &d2}, {"bersama", nil}}
	// Pelaku Manajer, SPV, dan Staf di divisi 1; Direksi, Admin, dan AI tanpa divisi.
	modify := map[string]bool{
		"direksi,sama": true, "direksi,lain": true, "direksi,bersama": true,
		"manajer,sama": true, "manajer,bersama": true,
		"spv,sama": true, "spv,bersama": true,
		"staf,sama": true, "staf,bersama": true,
		"ai,sama": true, "ai,lain": true, "ai,bersama": true,
	}
	lead := map[string]bool{
		"direksi,sama": true, "direksi,lain": true,
		"manajer,sama": true, "spv,sama": true,
		"ai,sama": true, "ai,lain": true,
	}
	for _, p := range people {
		s := Subject{ID: 1, Role: p.role, Service: p.service}
		if p.role.HasDivision() && !p.service {
			s.Division = &d1
		}
		if !CanView(s) {
			t.Errorf("%s tidak bisa melihat", p.name)
		}
		for _, r := range rels {
			key := p.name + "," + r.name
			if got := CanModify(s, r.div); got != modify[key] {
				t.Errorf("ubah %s: %v, mau %v", key, got, modify[key])
			}
			if r.div != nil {
				if got := CanLead(s, *r.div); got != lead[key] {
					t.Errorf("pimpin %s: %v, mau %v", key, got, lead[key])
				}
			}
		}
	}
}

func TestPeranModulSementara(t *testing.T) {
	for r, want := range map[Role]Role{
		RoleDireksi: RoleManager, RoleAdmin: RoleAdmin, RoleManager: RoleManager, RoleSPV: RoleStaff, RoleStaff: RoleStaff,
	} {
		if got := ModuleRole(r); got != want {
			t.Errorf("ModuleRole(%s) = %s, mau %s", r, got, want)
		}
	}
	if !RoleManager.HasDivision() || RoleDireksi.HasDivision() || RoleAdmin.HasDivision() || Role("bos").Valid() {
		t.Fatal("HasDivision atau Valid salah")
	}
}
