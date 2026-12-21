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

// HasDivision: semua peran berdivisi kecuali Admin (revisi 73, CHECK users_division_by_role). Direksi selalu di
// divisi Direksi dan akun layanan di Commerce; keduanya ditetapkan service akun, bukan dipilih di form.
func (r Role) HasDivision() bool {
	return r == RoleDireksi || r == RoleManager || r == RoleSPV || r == RoleStaff
}

// Subject adalah akun yang sedang memakai aplikasi, dibaca dari baris sesi setiap request, jadi perubahan peran dan
// divisi langsung berlaku.
type Subject struct {
	ID       int64
	Role     Role
	Division *int64
	Service  bool
	// Grants: izin lihat divisi lain yang disetujui (revisi 68). Diisi pemanggil yang butuh aturan lihat; nil berarti
	// tanpa izin.
	Grants []Grant
}

// Account adalah akun sasaran pengelolaan.
type Account struct {
	ID      int64
	Role    Role
	Service bool
}

// kelas akun untuk aturan level (keputusan Rifky 2026-12-08): Direksi > Admin > Manajer > SPV > Staf, dan akun
// layanan (AI) sebagai kelas sendiri yang dikelola Direksi, Admin, dan Manajer. Sejak revisi 68 akun layanan tidak
// mengelola akun siapa pun.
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
}

// assigns: peran yang boleh diberikan setiap kelas pelaku, saat membuat akun atau mengganti peran. Tidak ada yang
// memberi peran setara atau di atas levelnya, kecuali Direksi memberi Direksi.
var assigns = map[class][]Role{
	classDireksi: {RoleDireksi, RoleAdmin, RoleManager, RoleSPV, RoleStaff},
	classAdmin:   {RoleManager, RoleSPV, RoleStaff},
	classManager: {RoleSPV, RoleStaff},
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

// CanSeeStatus: halaman Status sistem dan status ekspor Drive hanya untuk Admin manusia (revisi 73 keputusan 3, c6).
func CanSeeStatus(s Subject) bool {
	return !s.Service && s.Role == RoleAdmin
}

// CanManageDivisions: daftar divisi dikelola Direksi, Admin, dan Manajer manusia.
func CanManageDivisions(s Subject) bool {
	return !s.Service && CanSeeAudit(s)
}

// CanManageLabel (jawaban 8): Direksi dan Admin semua label; Manajer hanya label divisinya, jadi tidak membuat atau
// mengubah label untuk semua divisi (division nil). SPV, Staf, dan akun layanan (revisi 68) tidak.
func CanManageLabel(s Subject, division *int64) bool {
	switch {
	case s.Service:
		return false
	case s.Role == RoleDireksi || s.Role == RoleAdmin:
		return true
	case s.Role == RoleManager:
		return division != nil && s.Division != nil && *s.Division == *division
	}
	return false
}

// CanOpenLauncher: NVM Launcher (dash.novoidminds.xyz) hanya untuk Admin manusia dan anggota manusia divisi Commerce
// (revisi 74). Akun layanan tidak, walau tercatat di Commerce; Direksi selalu di divisi Direksi. commerce 0 berarti
// divisi Commerce tidak ada, jadi hanya Admin. Revisi 77 tidak mengubahnya: tautan Dashboard divisi lain terpisah.
func CanOpenLauncher(s Subject, commerce int64) bool {
	if s.Service {
		return false
	}
	return s.Role == RoleAdmin || (commerce != 0 && s.Division != nil && *s.Division == commerce)
}

// CanEditDashboard (revisi 77): tautan Dashboard divisi diubah Admin untuk divisi mana pun, Manajer manusia untuk
// divisinya, dan Direksi untuk divisi Direksi (divisinya sendiri, dijaga trigger users_direksi_division). SPV, Staf,
// dan akun layanan tidak.
func CanEditDashboard(s Subject, division int64) bool {
	switch {
	case s.Service:
		return false
	case s.Role == RoleAdmin:
		return true
	case s.Role == RoleManager || s.Role == RoleDireksi:
		return s.Division != nil && *s.Division == division
	}
	return false
}

// IsDireksi: akun Direksi manusia. Divisinya selalu divisi Direksi (trigger users_direksi_division).
func IsDireksi(s Subject) bool { return !s.Service && s.Role == RoleDireksi }

// CanModify: Admin mengubah data semua divisi dan data bersama (revisi 73 keputusan 1). Direksi, Manajer, SPV, dan
// Staf hanya divisinya; akun layanan tidak mengubah apa pun (revisi 68). division nil berarti data bersama (Hub NVM
// dan papan di dalamnya), yang sejak revisi 73 hanya diubah Admin.
func CanModify(s Subject, division *int64) bool {
	switch {
	case ReadOnly(s):
		return false
	case s.Role == RoleAdmin:
		return true
	case division == nil:
		return false
	default:
		return s.Division != nil && *s.Division == *division
	}
}

// ReadOnly: akun layanan hanya melihat di semua modul (revisi 68). Admin tidak lagi (revisi 73).
func ReadOnly(s Subject) bool { return s.Service }

// CanLead: menyetujui task dan mengubah isian orang lain di satu divisi. Admin semua divisi (revisi 73); Direksi
// divisi Direksi; Manajer dan SPV divisinya. Akun layanan tidak.
func CanLead(s Subject, division int64) bool {
	if s.Service {
		return false
	}
	if s.Role == RoleAdmin {
		return true
	}
	return (s.Role == RoleDireksi || s.Role == RoleManager || s.Role == RoleSPV) && s.Division != nil &&
		*s.Division == division
}

// ModifyScope untuk /api/auth/me: all berarti semua divisi; selain itu daftar divisi yang boleh diubah.
func ModifyScope(s Subject) (all bool, divisions []int64) {
	switch {
	case ReadOnly(s):
		return false, []int64{}
	case s.Role == RoleAdmin:
		return true, []int64{}
	case s.Division != nil:
		return false, []int64{*s.Division}
	}
	return false, []int64{}
}
