package access

import "time"

// Aturan lihat revisi 68 (docs/akses.md bagian 2 dan 3), diubah revisi 73 dan 78 (docs/direksi.md bagian 3 dan
// R78-4). Admin melihat semua divisi; Direksi dan Sekretaris melihat Task, Arsip, dan Timeline divisi di daftar
// divisi direksinya, dan Task, Arsip, Timeline, serta Whiteboard divisi direksi lain; semua peran berdivisi melihat
// divisinya, ditambah divisi lain lewat izin per jenis yang masih berlaku. Hubungan per data (PIC, pembuat, PIC
// pinjaman) dihitung paket modulnya, bukan di sini.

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

// SeesAll: melihat data jenis k semua divisi tanpa izin. Sejak revisi 78 hanya Admin manusia; Direksi dan Sekretaris
// lewat daftar divisi direksinya (direksiSees). Akun layanan tidak (revisi 73 keputusan 9): hanya divisinya.
func SeesAll(s Subject, k Kind) bool { return SeesEverything(s) }

// direksiSees: divisi d terlihat untuk jenis k karena daftar lihat divisi direksi pelaku (Task, Arsip, Timeline) atau
// karena d divisi direksi lain (Task, Arsip, Timeline, Whiteboard; revisi 78 poin 4 dan 5). Aktivitas tidak.
func direksiSees(s Subject, k Kind, d int64) bool {
	if !IsDireksi(s) || k == KindAktivitas {
		return false
	}
	return (k != KindWhiteboard && has(s.Sees, d)) || has(s.Peers, d)
}

// SeesEverything: hanya Admin manusia yang melihat semua jenis di semua divisi.
func SeesEverything(s Subject) bool { return !s.Service && s.Role == RoleAdmin }

// CanSeeHub: Hub NVM dan papan bersama di dalamnya, hanya Admin (keputusan 8 dan 9). Direksi dan akun layanan tidak
// membukanya.
func CanSeeHub(s Subject) bool { return SeesEverything(s) }

// NoAktivitas: Direksi dan Sekretaris tidak punya Aktivitas sama sekali (keputusan 7), termasuk divisinya sendiri.
func NoAktivitas(s Subject) bool { return IsDireksi(s) }

// CanSee: data jenis k milik division boleh dilihat.
func CanSee(s Subject, k Kind, division int64, now time.Time) bool {
	if k == KindAktivitas && NoAktivitas(s) {
		return false
	}
	if SeesAll(s, k) || (s.Division != nil && *s.Division == division) || direksiSees(s, k, division) {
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
	for _, d := range append(append([]int64{}, s.Sees...), s.Peers...) {
		if direksiSees(s, k, d) && !has(ids, d) {
			ids = append(ids, d)
		}
	}
	for _, g := range s.Grants {
		if g.Kind == k && now.Before(g.Until) && !has(ids, g.Division) {
			ids = append(ids, g.Division)
		}
	}
	return false, ids
}

// CanAskAccess: Manajer, SPV, dan Staf berdivisi meminta izin (jawaban b revisi 68), termasuk akun layanan (revisi
// 73 keputusan 9). Sejak revisi 78 juga Direksi dan Sekretaris, untuk divisi biasa di luar daftar divisi direksinya,
// hanya jenis di DireksiAskKinds (e4).
func CanAskAccess(s Subject) bool {
	return s.Division != nil && (s.Role == RoleManager || s.Role == RoleSPV || s.Role == RoleStaff || IsDireksi(s))
}

// DireksiAskKinds: jenis yang boleh diminta Direksi dan Sekretaris (revisi 78 e4). Aktivitas dan Whiteboard divisi
// biasa tetap tertutup seperti revisi 73.
var DireksiAskKinds = []Kind{KindTask, KindArsip, KindTimeline}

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
