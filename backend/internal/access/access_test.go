package access

import (
	"fmt"
	"testing"
	"time"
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
		{"sekretaris", RoleSekretaris, false},
		{"admin", RoleAdmin, false},
		{"manajer", RoleManager, false},
		{"spv", RoleSPV, false},
		{"staf", RoleStaff, false},
		{"ai", RoleManager, true},
	}
	// pelaku > sasaran yang boleh dikelola. Revisi 78: Sekretaris dibuat dan dikelola Direksi dan Admin; Sekretaris
	// mengelola Manajer, SPV, dan Staf saja (akun AI tidak, jawaban e1). Revisi 79: Admin manusia mengelola semua
	// kelas, termasuk Direksi dan Admin lain; Sekretaris tetap tidak mengelola Admin.
	manageAllowed = map[string]bool{
		"direksi>direksi": true, "direksi>sekretaris": true, "direksi>admin": true, "direksi>manajer": true,
		"direksi>spv": true, "direksi>staf": true, "direksi>ai": true,
		"sekretaris>manajer": true, "sekretaris>spv": true, "sekretaris>staf": true,
		"admin>direksi": true, "admin>sekretaris": true, "admin>admin": true, "admin>manajer": true, "admin>spv": true,
		"admin>staf": true, "admin>ai": true,
		"manajer>spv": true, "manajer>staf": true, "manajer>ai": true,
	}
	assignAllowed = map[string]bool{
		"direksi>direksi": true, "direksi>sekretaris": true, "direksi>admin": true, "direksi>manager": true,
		"direksi>spv": true, "direksi>staff": true,
		"sekretaris>manager": true, "sekretaris>spv": true, "sekretaris>staff": true,
		"admin>direksi": true, "admin>sekretaris": true, "admin>admin": true, "admin>manager": true, "admin>spv": true,
		"admin>staff": true,
		"manajer>spv": true, "manajer>staff": true,
	}
	// Penanda layanan: pelaku manusia yang mengelola kelas AI, terhadap sasaran yang boleh dikelolanya.
	serviceAllowed = map[string]bool{
		"direksi>direksi": true, "direksi>sekretaris": true, "direksi>admin": true, "direksi>manajer": true,
		"direksi>spv": true, "direksi>staf": true, "direksi>ai": true,
		"admin>direksi": true, "admin>sekretaris": true, "admin>admin": true, "admin>manajer": true, "admin>spv": true,
		"admin>staf": true, "admin>ai": true,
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
		// Revisi 68: akun layanan hanya melihat, tidak mengelola akun siapa pun.
		wantPage := a.name == "direksi" || a.name == "sekretaris" || a.name == "admin" || a.name == "manajer"
		if ManagesAccounts(s) != wantPage {
			t.Errorf("halaman Pengguna %s: %v, mau %v", a.name, ManagesAccounts(s), wantPage)
		}
	}
}

func TestHalamanPerPeran(t *testing.T) {
	want := map[string][3]bool{ // audit, status, divisi
		"direksi":    {true, false, true},
		"sekretaris": {true, false, true},
		"admin":      {true, true, true},
		"manajer":    {true, false, true},
		"spv":        {false, false, false},
		"staf":       {false, false, false},
		// Revisi 73 jawaban c6: Status hanya Admin manusia.
		"ai": {true, false, false},
	}
	for _, p := range people {
		s := Subject{ID: 1, Role: p.role, Service: p.service}
		got := [3]bool{CanSeeAudit(s), CanSeeStatus(s), CanManageDivisions(s)}
		if got != want[p.name] {
			t.Errorf("%s: audit, status, divisi = %v, mau %v", p.name, got, want[p.name])
		}
	}
}

// subjectFor: pelaku di divisi 1 (Manajer, SPV, Staf, dan AI di Commerce), Direksi dan Sekretaris di divisi
// direksi 9 dengan daftar lihat divisi 3 dan divisi direksi lain 8 (revisi 78), Admin tanpa divisi (revisi 73).
func subjectFor(name string, role Role, service bool) Subject {
	d1, dir := int64(1), int64(9)
	s := Subject{ID: 1, Role: role, Service: service}
	switch {
	case role == RoleDireksi || role == RoleSekretaris:
		s.Division = &dir
		s.Sees = []int64{3}
		s.Peers = []int64{8}
	case role != RoleAdmin:
		s.Division = &d1
	}
	return s
}

func TestUbahPerDivisi(t *testing.T) {
	d1, d2, dir := int64(1), int64(2), int64(9)
	type rel struct {
		name string
		div  *int64
	}
	rels := []rel{{"sama", &d1}, {"lain", &d2}, {"direksi", &dir}, {"bersama", nil}}
	// Revisi 73: Admin mengubah semua divisi dan Hub; Direksi hanya divisi Direksi; akun layanan hanya melihat.
	modify := map[string]bool{
		"admin,sama": true, "admin,lain": true, "admin,direksi": true, "admin,bersama": true,
		"direksi,direksi": true, "sekretaris,direksi": true,
		"manajer,sama": true, "spv,sama": true, "staf,sama": true,
	}
	lead := map[string]bool{
		"admin,sama": true, "admin,lain": true, "admin,direksi": true,
		"direksi,direksi": true, "sekretaris,direksi": true,
		"manajer,sama": true, "spv,sama": true,
	}
	for _, p := range people {
		s := subjectFor(p.name, p.role, p.service)
		if ReadOnly(s) != (p.name == "ai") {
			t.Errorf("hanya lihat %s salah", p.name)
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
	if all, _ := ModifyScope(subjectFor("admin", RoleAdmin, false)); !all {
		t.Error("Admin harus mengubah semua divisi")
	}
	if all, ids := ModifyScope(subjectFor("direksi", RoleDireksi, false)); all || len(ids) != 1 || ids[0] != dir {
		t.Errorf("Direksi mengubah %v %v, mau hanya divisi Direksi", all, ids)
	}
}

func TestPeranBerdivisi(t *testing.T) {
	if !RoleManager.HasDivision() || !RoleDireksi.HasDivision() || RoleAdmin.HasDivision() || Role("bos").Valid() {
		t.Fatal("HasDivision atau Valid salah")
	}
}

func TestLihatPerDivisi(t *testing.T) {
	d1, d2, d3, dir := int64(1), int64(2), int64(3), int64(9)
	now := time.Date(2026, 12, 11, 10, 0, 0, 0, time.UTC)
	grants := []Grant{
		{Kind: KindTask, Division: d2, Until: now.Add(time.Hour)},
		{Kind: KindWhiteboard, Division: d2, Until: now.Add(-time.Second)},
	}
	for _, p := range people {
		s := subjectFor(p.name, p.role, p.service)
		s.Grants = grants
		// Revisi 73 keputusan 9: akun layanan seperti Manajer, hanya divisinya plus izin; Admin saja yang melihat semua.
		everything := p.name == "admin"
		if SeesEverything(s) != everything || CanSeeHub(s) != everything {
			t.Errorf("%s: semua jenis %v, Hub %v", p.name, SeesEverything(s), CanSeeHub(s))
		}
		if everything {
			if !CanSee(s, KindArsip, d3, now) || !CanSee(s, KindAktivitas, dir, now) || CanAskAccess(s) {
				t.Errorf("%s harus melihat semua tanpa meminta", p.name)
			}
			continue
		}
		if p.name == "direksi" || p.name == "sekretaris" {
			// Revisi 78: Task, Arsip, Timeline divisinya, daftar lihat (3), divisi direksi lain (8), dan izin; divisi
			// biasa di luar daftar (1) tidak; Whiteboard divisinya dan divisi direksi lain; Aktivitas tidak sama sekali.
			peer := int64(8)
			for _, c := range []struct {
				k    Kind
				div  int64
				want bool
			}{
				{KindTask, d3, true}, {KindArsip, d3, true}, {KindTimeline, d3, true}, {KindTimeline, dir, true},
				{KindTask, d1, false}, {KindArsip, d1, false}, {KindTask, d2, true}, {KindArsip, d2, false},
				{KindTask, peer, true}, {KindTimeline, peer, true}, {KindWhiteboard, peer, true},
				{KindAktivitas, d3, false}, {KindAktivitas, dir, false}, {KindAktivitas, peer, false},
				{KindWhiteboard, d3, false}, {KindWhiteboard, dir, true},
			} {
				if got := CanSee(s, c.k, c.div, now); got != c.want {
					t.Errorf("direksi %s divisi %d: %v, mau %v", c.k, c.div, got, c.want)
				}
			}
			if all, ids := VisibleDivisions(s, KindAktivitas, now); all || len(ids) != 0 {
				t.Errorf("direksi Aktivitas terlihat %v %v", all, ids)
			}
			if all, ids := VisibleDivisions(s, KindWhiteboard, now); all || len(ids) != 2 {
				t.Errorf("direksi Whiteboard terlihat %v %v", all, ids)
			}
			// Jawaban e4: divisi di luar daftar diminta seperti peran biasa, tetapi Direksi tidak menyetujui.
			if !CanAskAccess(s) || CanApproveAccess(s, d1) || CanApproveAny(s) {
				t.Error("Direksi dan Sekretaris meminta akses tetapi tidak menyetujui")
			}
			continue
		}
		cases := []struct {
			k    Kind
			div  int64
			want bool
		}{
			{KindTask, d1, true}, {KindAktivitas, d1, true},
			{KindTask, d2, true},        // izin berlaku
			{KindArsip, d2, false},      // jenis lain
			{KindWhiteboard, d2, false}, // izin habis
			{KindTask, d3, false},
			{KindTimeline, dir, false}, // jawaban a: Direksi saja tidak terlihat
		}
		for _, c := range cases {
			if got := CanSee(s, c.k, c.div, now); got != c.want {
				t.Errorf("%s %s divisi %d: %v, mau %v", p.name, c.k, c.div, got, c.want)
			}
		}
		if _, ids := VisibleDivisions(s, KindTask, now); len(ids) != 2 || ids[0] != d1 || ids[1] != d2 {
			t.Errorf("%s: divisi terlihat %v", p.name, ids)
		}
		if _, ids := VisibleDivisions(s, KindWhiteboard, now); len(ids) != 1 {
			t.Errorf("%s: izin habis masih terlihat %v", p.name, ids)
		}
		if !CanAskAccess(s) {
			t.Errorf("%s harus boleh meminta akses", p.name)
		}
		if CanApproveAccess(s, d1) != (p.name == "manajer") || CanApproveAccess(s, d2) ||
			CanApproveAny(s) != (p.name == "manajer") {
			t.Errorf("%s: hak menyetujui salah", p.name)
		}
	}
	// Revisi 73 jawaban c7: Admin penyetuju cadangan, bukan Direksi.
	if !CanApproveAccess(Subject{Role: RoleAdmin}, d3) || !CanApproveAny(Subject{Role: RoleAdmin}) ||
		CanApproveAccess(Subject{Role: RoleManager, Service: true}, d3) {
		t.Error("Admin harus boleh menyetujui, akun layanan tidak")
	}
}

// Revisi 74: Launcher hanya Admin manusia dan anggota manusia Commerce.
func TestCanOpenLauncher(t *testing.T) {
	com, mkt, dir := int64(5), int64(1), int64(9)
	for _, c := range []struct {
		name     string
		s        Subject
		commerce int64
		want     bool
	}{
		{"admin", Subject{Role: RoleAdmin}, com, true},
		{"admin tanpa Commerce", Subject{Role: RoleAdmin}, 0, true},
		{"staf Commerce", Subject{Role: RoleStaff, Division: &com}, com, true},
		{"manajer Commerce", Subject{Role: RoleManager, Division: &com}, com, true},
		{"staf Marketing", Subject{Role: RoleStaff, Division: &mkt}, com, false},
		{"manajer Marketing", Subject{Role: RoleManager, Division: &mkt}, com, false},
		{"direksi", Subject{Role: RoleDireksi, Division: &dir}, com, false},
		{"cocom di Commerce", Subject{Role: RoleManager, Division: &com, Service: true}, com, false},
		{"Commerce tidak ada", Subject{Role: RoleStaff, Division: &mkt}, 0, false},
	} {
		if got := CanOpenLauncher(c.s, c.commerce); got != c.want {
			t.Errorf("%s: %v, mau %v", c.name, got, c.want)
		}
	}
}

// Revisi 77: tautan Dashboard divisi diubah Admin (semua divisi), Manajer manusia (divisinya), Direksi (divisi Direksi).
func TestCanEditDashboard(t *testing.T) {
	com, mkt, dir := int64(5), int64(1), int64(9)
	for _, c := range []struct {
		name     string
		s        Subject
		division int64
		want     bool
	}{
		{"admin divisi lain", Subject{Role: RoleAdmin}, mkt, true},
		{"admin divisi Direksi", Subject{Role: RoleAdmin}, dir, true},
		{"manajer divisinya", Subject{Role: RoleManager, Division: &mkt}, mkt, true},
		{"manajer divisi lain", Subject{Role: RoleManager, Division: &mkt}, com, false},
		{"direksi divisi Direksi", Subject{Role: RoleDireksi, Division: &dir}, dir, true},
		{"direksi divisi lain", Subject{Role: RoleDireksi, Division: &dir}, mkt, false},
		{"spv divisinya", Subject{Role: RoleSPV, Division: &mkt}, mkt, false},
		{"staf divisinya", Subject{Role: RoleStaff, Division: &mkt}, mkt, false},
		{"akun layanan Manajer", Subject{Role: RoleManager, Division: &com, Service: true}, com, false},
		{"akun layanan Admin", Subject{Role: RoleAdmin, Service: true}, com, false},
	} {
		if got := CanEditDashboard(c.s, c.division); got != c.want {
			t.Errorf("%s: %v, mau %v", c.name, got, c.want)
		}
	}
}

// Revisi 78 poin 2, 3, 6: divisi direksi dikelola Admin dan Direksi; daftar lihat diatur Admin dan Direksi divisi itu.
func TestDivisiDireksiPerPeran(t *testing.T) {
	for _, p := range people {
		s := subjectFor(p.name, p.role, p.service)
		manage := p.name == "direksi" || p.name == "admin"
		if CanManageDireksiDivisions(s) != manage {
			t.Errorf("%s kelola divisi direksi: %v, mau %v", p.name, !manage, manage)
		}
		if got := CanSetDireksiViews(s, 9); got != manage {
			t.Errorf("%s atur daftar lihat divisinya: %v, mau %v", p.name, got, manage)
		}
		if got := CanSetDireksiViews(s, 8); got != (p.name == "admin") {
			t.Errorf("%s atur daftar lihat divisi direksi lain: %v", p.name, got)
		}
	}
}
