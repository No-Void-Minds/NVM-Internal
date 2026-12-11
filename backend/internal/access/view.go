package access

import "time"

// Aturan lihat revisi 68 (docs/akses.md bagian 2 dan 3). Direksi, Admin, dan akun layanan melihat semua divisi;
// Manajer, SPV, dan Staf melihat divisinya, ditambah divisi lain lewat izin per jenis yang masih berlaku. Hubungan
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

// SeesAll: Direksi, Admin, dan akun layanan melihat semua divisi tanpa izin.
func SeesAll(s Subject) bool {
	return s.Service || s.Role == RoleDireksi || s.Role == RoleAdmin
}

// CanSeeHub: Hub NVM dan papan bersama di dalamnya. Direksi mengubah; Admin dan akun layanan hanya melihat.
func CanSeeHub(s Subject) bool { return SeesAll(s) }

// CanSee: data jenis k milik division boleh dilihat.
func CanSee(s Subject, k Kind, division int64, now time.Time) bool {
	if SeesAll(s) || (s.Division != nil && *s.Division == division) {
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
	if SeesAll(s) {
		return true, []int64{}
	}
	ids = []int64{}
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

// CanAskAccess: semua peran yang tidak melihat semua divisi boleh meminta izin (jawaban b), selama berdivisi.
func CanAskAccess(s Subject) bool { return !SeesAll(s) && s.Division != nil }

// CanApproveAccess: Manajer divisi itu menyetujui, menolak, dan mencabut izin ke divisinya. Direksi selalu boleh
// (cadangan untuk divisi tanpa Manajer aktif, jawaban e3, dan karena Direksi melihat semua).
func CanApproveAccess(s Subject, division int64) bool {
	if s.Service {
		return false
	}
	if s.Role == RoleDireksi {
		return true
	}
	return s.Role == RoleManager && s.Division != nil && *s.Division == division
}

// CanApproveAny: halaman Akses menampilkan tab "Ke timku" untuk Manajer berdivisi dan Direksi.
func CanApproveAny(s Subject) bool {
	return !s.Service && (s.Role == RoleDireksi || (s.Role == RoleManager && s.Division != nil))
}
