package access

import "time"

// Aturan lihat revisi 68 (docs/akses.md bagian 2 dan 3), diubah revisi 73 (docs/direksi.md bagian 3). Admin melihat
// semua divisi; Direksi melihat Task, Arsip, dan Timeline semua divisi; Manajer, SPV, Staf, dan akun layanan melihat
// divisinya, ditambah divisi lain lewat izin per jenis yang masih berlaku. Hubungan
// per data (PIC, pembuat, PIC pinjaman) dihitung paket modulnya, bukan di sini.

// Kind: jenis izin lihat. Nilainya sama dengan CHECK access_requests.kind.
type Kind string

const (
	KindTimeline   Kind = "timeline"
	KindTask       Kind = "task"
	KindAktivitas  Kind = "aktivitas"
	KindArsip      Kind = "arsip"
	KindWhiteboard Kind = "whiteboard"
)

// Kinds berurutan seperti di popup minta akses.
var Kinds = []Kind{KindTask, KindArsip, KindAktivitas, KindTimeline, KindWhiteboard}

func (k Kind) Valid() bool {
	for _, v := range Kinds {
		if k == v {
			return true
		}
	}
	return false
}

// Grant: izin lihat yang sudah disetujui. Until dibandingkan dengan jam pemeriksaan, jadi izin yang lewat waktunya
// berhenti tanpa menunggu job apa pun.
type Grant struct {
	Kind     Kind      `json:"kind"`
	Division int64     `json:"division_id"`
	Until    time.Time `json:"until"`
}

// SeesAll: melihat data jenis k semua divisi tanpa izin. Admin semua jenis. Direksi hanya Task,
// Arsip, dan Timeline (revisi 73 keputusan 5, 6, dan c1); Aktivitas tidak sama sekali dan Whiteboard hanya Papan
// Direksi, yaitu papan divisinya sendiri. Akun layanan tidak (revisi 73 keputusan 9): hanya divisinya.
func SeesAll(s Subject, k Kind) bool {
	if SeesEverything(s) {
		return true
	}
	return IsDireksi(s) && (k == KindTask || k == KindArsip || k == KindTimeline)
}

// SeesEverything: hanya Admin manusia yang melihat semua jenis di semua divisi.
func SeesEverything(s Subject) bool { return !s.Service && s.Role == RoleAdmin }

// CanSeeHub: Hub NVM dan papan bersama di dalamnya, hanya Admin (keputusan 8 dan 9). Direksi dan akun layanan tidak
// membukanya.
func CanSeeHub(s Subject) bool { return SeesEverything(s) }

// NoAktivitas: Direksi tidak punya Aktivitas sama sekali (keputusan 7), termasuk divisinya sendiri.
func NoAktivitas(s Subject) bool { return IsDireksi(s) }

// CanSee: data jenis k milik division boleh dilihat.
func CanSee(s Subject, k Kind, division int64, now time.Time) bool {
	if k == KindAktivitas && NoAktivitas(s) {
		return false
	}
	if SeesAll(s, k) || (s.Division != nil && *s.Division == division) {
		return true
	}
	for _, g := range s.Grants {
		if g.Kind == k && g.Division == division && now.Before(g.Until) {
			return true
		}
	}
	return false
}

// VisibleDivisions: all true berarti semua divisi; selain itu daftar divisi yang terlihat untuk jenis k (divisi
// sendiri lebih dulu). Selalu slice kosong, bukan nil, karena dikirim ke parameter array sqlc.
func VisibleDivisions(s Subject, k Kind, now time.Time) (all bool, ids []int64) {
	if SeesAll(s, k) {
		return true, []int64{}
	}
	ids = []int64{}
	if k == KindAktivitas && NoAktivitas(s) {
		return false, ids
	}
	if s.Division != nil {
		ids = append(ids, *s.Division)
	}
	for _, g := range s.Grants {
		if g.Kind == k && now.Before(g.Until) && !has(ids, g.Division) {
			ids = append(ids, g.Division)
		}
	}
	return false, ids
}

// CanAskAccess: Manajer, SPV, dan Staf berdivisi meminta izin (jawaban b revisi 68), termasuk akun layanan (revisi
// 73 keputusan 9). Direksi tidak: Task dan Timeline sudah terbuka, Aktivitas dan Whiteboard divisi lain memang
// tertutup untuknya.
func CanAskAccess(s Subject) bool {
	return s.Division != nil && (s.Role == RoleManager || s.Role == RoleSPV || s.Role == RoleStaff)
}

// CanApproveAccess: Manajer divisi itu menyetujui, menolak, dan mencabut izin ke divisinya. Admin selalu boleh
// (cadangan untuk divisi tanpa Manajer aktif, jawaban c7 revisi 73, menggantikan Direksi).
func CanApproveAccess(s Subject, division int64) bool {
	if s.Service {
		return false
	}
	if s.Role == RoleAdmin {
		return true
	}
	return s.Role == RoleManager && s.Division != nil && *s.Division == division
}

// CanApproveAny: halaman Akses menampilkan tab "Ke timku" untuk Manajer berdivisi dan Admin.
func CanApproveAny(s Subject) bool {
	return !s.Service && (s.Role == RoleAdmin || (s.Role == RoleManager && s.Division != nil))
}
