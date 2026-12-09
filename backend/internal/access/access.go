// Package access adalah satu-satunya tempat aturan peran, level pengelolaan akun, dan hak per divisi (revisi 63,
// docs/organisasi.md bagian 4). Paket lain memanggilnya dan hanya menambah hubungan khusus modulnya (pembuat, PIC,
// akses Timeline). Paket ini tidak bergantung pada paket lain di aplikasi, supaya bisa dipakai sqlc sebagai tipe
// kolom users.role.
package access

// Role adalah nilai kolom users.role (CHECK users_role_known).
type Role string

const (
	RoleDireksi Role = "direksi"
	RoleAdmin   Role = "admin"
	RoleManager Role = "manager"
	RoleSPV     Role = "spv"
	RoleStaff   Role = "staff"
)

// Roles berurutan dari level tertinggi.
var Roles = []Role{RoleDireksi, RoleAdmin, RoleManager, RoleSPV, RoleStaff}

func (r Role) Valid() bool {
	for _, v := range Roles {
		if r == v {
			return true
		}
	}
	return false
}

// HasDivision: Manajer, SPV, dan Staf wajib berdivisi; Direksi dan Admin tidak (CHECK users_division_by_role).
// Akun layanan juga tidak berdivisi walau berperan Manajer; itu diperiksa dari penandanya.
func (r Role) HasDivision() bool {
	return r == RoleManager || r == RoleSPV || r == RoleStaff
}

// Subject adalah akun yang sedang memakai aplikasi, dibaca dari baris sesi setiap request, jadi perubahan peran dan
// divisi langsung berlaku.
type Subject struct {
	ID       int64
	Role     Role
	Division *int64
	Service  bool
}

// Account adalah akun sasaran pengelolaan.
type Account struct {
	ID      int64
	Role    Role
	Service bool
}

// kelas akun untuk aturan level (keputusan Rifky 2026-12-08): Direksi > Admin > Manajer > SPV > Staf, dan akun
// layanan (AI) sebagai kelas sendiri yang dikelola Direksi, Admin, dan Manajer.
type class int

const (
	classNone class = iota
	classStaff
	classSPV
	classAI
	classManager
	classAdmin
	classDireksi
)

func classOf(r Role, service bool) class {
	if service {
		return classAI
	}
	switch r {
	case RoleDireksi:
		return classDireksi
	case RoleAdmin:
		return classAdmin
	case RoleManager:
		return classManager
	case RoleSPV:
		return classSPV
	case RoleStaff:
		return classStaff
	}
	return classNone
}

// manages: kelas akun yang boleh dikelola setiap kelas pelaku. Direksi semua kelas termasuk Direksi lain.
var manages = map[class][]class{
	classDireksi: {classDireksi, classAdmin, classManager, classAI, classSPV, classStaff},
	classAdmin:   {classManager, classAI, classSPV, classStaff},
	classManager: {classAI, classSPV, classStaff},
	classAI:      {classSPV, classStaff},
}

// assigns: peran yang boleh diberikan setiap kelas pelaku, saat membuat akun atau mengganti peran. Tidak ada yang
// memberi peran setara atau di atas levelnya, kecuali Direksi memberi Direksi.
var assigns = map[class][]Role{
	classDireksi: {RoleDireksi, RoleAdmin, RoleManager, RoleSPV, RoleStaff},
	classAdmin:   {RoleManager, RoleSPV, RoleStaff},
	classManager: {RoleSPV, RoleStaff},
	classAI:      {RoleSPV, RoleStaff},
}

func has[T comparable](list []T, v T) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

// ManagesAccounts: boleh membuka halaman Pengguna dan mengelola sebagian akun.
func ManagesAccounts(s Subject) bool {
	return len(manages[classOf(s.Role, s.Service)]) > 0
}

// CanManageAccount: buat, ubah, nonaktif, aktifkan, reset password, buka kunci, cabut sesi, dan penanda layanan
// hanya untuk akun yang levelnya di bawah pelaku. Akun sendiri tidak pernah lewat jalur ini (halaman Profil).
func CanManageAccount(s Subject, t Account) bool {
	if s.ID == t.ID {
		return false
	}
	return has(manages[classOf(s.Role, s.Service)], classOf(t.Role, t.Service))
}

// AssignableRoles: peran yang boleh diberikan pelaku.
func AssignableRoles(s Subject) []Role {
	out := assigns[classOf(s.Role, s.Service)]
	if out == nil {
		return []Role{}
	}
	return out
}

func CanAssignRole(s Subject, r Role) bool {
	return has(AssignableRoles(s), r)
}

// CanSetService: penanda akun layanan diubah Direksi, Admin, dan Manajer manusia (revisi 61), terhadap akun yang
// boleh mereka kelola. Akun layanan tidak mengubah penanda siapa pun. Menyalakan menjadikan sasaran kelas AI, yang
// dikelola ketiga peran itu; mematikan menuntut peran baru yang boleh diberikan pelaku (diperiksa terpisah).
func CanSetService(s Subject, t Account) bool {
	if s.Service || !CanManageAccount(s, t) {
		return false
	}
	return has(manages[classOf(s.Role, false)], classAI)
}

// Keeper: akun yang dihitung untuk batas "minimal satu Direksi atau Admin manusia aktif".
func Keeper(r Role, service bool) bool {
	return !service && (r == RoleDireksi || r == RoleAdmin)
}

// CanSeeAudit: Direksi, Admin, Manajer (seluruh audit log, keputusan 2026-12-08), dan akun layanan.
func CanSeeAudit(s Subject) bool {
	return s.Service || s.Role == RoleDireksi || s.Role == RoleAdmin || s.Role == RoleManager
}

// CanSeeStatus: halaman Status sistem untuk Admin dan Direksi; akun layanan tetap seperti revisi 60.
func CanSeeStatus(s Subject) bool {
	return s.Service || s.Role == RoleDireksi || s.Role == RoleAdmin
}

// CanManageDivisions: daftar divisi dikelola Direksi, Admin, dan Manajer (dan akun layanan, seperti rute pengelolaan
// lain sejak revisi 60).
func CanManageDivisions(s Subject) bool {
	return CanSeeAudit(s)
}

// CanManageLabel (jawaban 8): Direksi, Admin, dan akun layanan semua label; Manajer hanya label divisinya, jadi
// tidak membuat atau mengubah label untuk semua divisi (division nil). SPV dan Staf tidak.
func CanManageLabel(s Subject, division *int64) bool {
	switch {
	case s.Service || s.Role == RoleDireksi || s.Role == RoleAdmin:
		return true
	case s.Role == RoleManager:
		return division != nil && s.Division != nil && *s.Division == *division
	}
	return false
}

// CanView: semua akun yang login melihat semua divisi. Satu tempat bila aturan ini berubah.
func CanView(Subject) bool { return true }

// CanModify: Direksi dan akun layanan mengubah data semua divisi; Manajer, SPV, dan Staf hanya divisinya; Admin
// tidak mengubah data. division nil berarti data bersama (mis. Hub NVM), yang diubah semua kecuali Admin.
func CanModify(s Subject, division *int64) bool {
	switch {
	case s.Role == RoleAdmin:
		return false
	case s.Role == RoleDireksi || s.Service:
		return true
	case division == nil:
		return true
	default:
		return s.Division != nil && *s.Division == *division
	}
}

// CanLead: menyetujui task dan mengubah isian orang lain di satu divisi. Direksi dan akun layanan semua divisi;
// Manajer dan SPV divisinya.
func CanLead(s Subject, division int64) bool {
	if s.Role == RoleDireksi || s.Service {
		return true
	}
	return (s.Role == RoleManager || s.Role == RoleSPV) && s.Division != nil && *s.Division == division
}

// ModuleRole: peran yang dipakai aturan modul (task, Aktivitas, Timeline, Whiteboard) sampai tahap O2 sampai O4
// memindahkan modul itu ke CanModify dan CanLead. Direksi memakai aturan Manajer (semua divisi, sama dengan
// tujuan akhirnya). SPV memakai aturan Staf sampai O2, supaya SPV tidak mendapat hak Manajer di divisi lain
// sebelum pembatasan per divisi ada.
func ModuleRole(r Role) Role {
	switch r {
	case RoleDireksi:
		return RoleManager
	case RoleSPV:
		return RoleStaff
	}
	return r
}

// ModifyScope untuk /api/auth/me: all berarti semua divisi; selain itu daftar divisi yang boleh diubah.
func ModifyScope(s Subject) (all bool, divisions []int64) {
	switch {
	case s.Role == RoleAdmin:
		return false, []int64{}
	case s.Role == RoleDireksi || s.Service:
		return true, []int64{}
	case s.Division != nil:
		return false, []int64{*s.Division}
	}
	return false, []int64{}
}
