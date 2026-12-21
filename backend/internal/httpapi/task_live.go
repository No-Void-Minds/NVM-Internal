package httpapi

import (
	"context"
	"encoding/json"
	"log/slog"
	"regexp"
	"slices"
	"sync"
	"time"

	"github.com/gin-gonic/gin"

	"nvm-internal/internal/access"
	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/whiteboard"
)

// Papan task realtime (revisi 47). Server hanya menyiarkan bahwa sebuah task berubah: id, versi, aksi, dan siapa
// pelakunya, tanpa isi task. Klien yang membuka papan, Arsip, atau detail mengambil ulang lewat REST, jadi filter,
// lingkup Task saya, batas 10 kartu Completed, dan hak akses tetap dihitung server. Sejak revisi 68 event hanya
// dikirim ke koneksi yang boleh melihat task itu (docs/akses.md bagian 7), supaya id dan judul pelaku task divisi lain
// tidak bocor lewat penanda.

// Aksi event, dipakai klien untuk teks toast.
const (
	aksiBaru    = "baru"
	aksiUbah    = "ubah"
	aksiPindah  = "pindah"
	aksiCentang = "centang"
	aksiHapus   = "hapus"
)

// liveTaskKey: handler pembuat task menaruh id task baru di sini, karena rute POST /tasks tidak punya :id.
const liveTaskKey = "live_task_id"

// tabHeader: id acak per tab dari klien. Event membawanya kembali supaya tab pelaku tidak menampilkan
// pemberitahuan "diubah orang lain" untuk perubahannya sendiri. Bukan penanda keamanan.
const tabHeader = "X-Tab-Id"

var tabPattern = regexp.MustCompile(`^[A-Za-z0-9-]{1,64}$`)

type taskEvent struct {
	T       string `json:"t"`
	TaskID  string `json:"task_id"`
	Version int32  `json:"version"`
	// DivisionID: divisi task (revisi 63 O2). 0 bila task tidak terbaca; klien lalu tetap memuat ulang.
	DivisionID int64  `json:"division_id"`
	Aksi       string `json:"aksi"`
	Pelaku     string `json:"pelaku"`
	PelakuID   int64  `json:"pelaku_id,omitempty"`
	Tab        string `json:"tab,omitempty"`
}

type taskLiveClient struct {
	userID int64
	// sub: peran, divisi, dan izin lihat saat koneksi dibuka; izin diperbarui regrant. Pindah divisi atau ganti peran
	// menutup koneksi (O4), jadi sisanya tidak basi. Dibaca dan ditulis di bawah taskLive.mu.
	sub  access.Subject
	send chan []byte
	kick func(string)
}

// liveAudience: siapa yang boleh menerima event satu task, dibaca sekali per event, bukan per koneksi.
type liveAudience struct {
	ok              bool
	division        int64
	users           []int64
	borrowDivisions []int64
}

// sees sama dengan aturan task.Visible: divisi terlihat untuk Task atau Arsip, orang terkait, dan Manajer divisi PIC
// pinjaman. Task yang gagal dibaca hanya dikirim ke yang melihat semua divisi.
func (a liveAudience) sees(sub access.Subject, now time.Time) bool {
	if access.SeesAll(sub, access.KindTask) {
		return true
	}
	if !a.ok {
		return false
	}
	if access.CanSee(sub, access.KindTask, a.division, now) || access.CanSee(sub, access.KindArsip, a.division, now) ||
		slices.Contains(a.users, sub.ID) {
		return true
	}
	return sub.Role == access.RoleManager && !sub.Service && sub.Division != nil &&
		slices.Contains(a.borrowDivisions, *sub.Division)
}

type taskLive struct {
	mu      sync.Mutex
	clients map[*taskLiveClient]bool
	conns   map[int64]int
}

func newTaskLive() *taskLive {
	return &taskLive{clients: map[*taskLiveClient]bool{}, conns: map[int64]int{}}
}

// register memakai batas tab yang sama dengan Whiteboard.
func (h *taskLive) register(c *taskLiveClient) bool {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.conns[c.userID] >= whiteboard.MaxConnsPerUser {
		return false
	}
	h.conns[c.userID]++
	h.clients[c] = true
	return true
}

func (h *taskLive) unregister(c *taskLiveClient) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if !h.clients[c] {
		return
	}
	delete(h.clients, c)
	if h.conns[c.userID]--; h.conns[c.userID] <= 0 {
		delete(h.conns, c.userID)
	}
}

// publish tidak pernah menunggu: antrean klien yang penuh berarti koneksinya terlalu lambat, jadi ditutup. Klien
// menyambung ulang lalu memuat ulang papan sekali, jadi tidak ada event yang hilang diam-diam.
// before: audiens sebelum perubahan (nil untuk task baru). Yang tadinya melihat task lalu tidak lagi (mis. dilepas dari
// PIC atau task dipindah ke divisi lain) menerima task_gone tanpa isi, supaya kartunya hilang dari papannya.
func (h *taskLive) publish(ev taskEvent, before *liveAudience, after liveAudience, now time.Time) {
	ev.T = "task"
	b, _ := json.Marshal(ev)
	gone, _ := json.Marshal(gin.H{"t": "task_gone", "task_id": ev.TaskID})
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.clients {
		msg := b
		if !after.sees(c.sub, now) {
			if before == nil || !before.sees(c.sub, now) {
				continue
			}
			msg = gone
		}
		select {
		case c.send <- msg:
		default:
			if c.kick != nil {
				go c.kick("Koneksi terlalu lambat, menyambung ulang.")
			}
		}
	}
}

// regrant memperbarui izin lihat semua koneksi seorang pengguna setelah izinnya berubah.
func (h *taskLive) regrant(userID int64, grants []access.Grant) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.clients {
		if c.userID == userID {
			c.sub.Grants = grants
		}
	}
}

// resee memperbarui daftar lihat divisi direksi (revisi 78) semua koneksi seorang Direksi atau Sekretaris.
func (h *taskLive) resee(userID int64, sees []int64) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.clients {
		if c.userID == userID {
			c.sub.Sees = append([]int64{}, sees...)
		}
	}
}

// publishTo mengirim pesan hanya ke koneksi milik satu pengguna (lonceng notifikasi, revisi 64). Aturan antrean
// penuh sama dengan publish.
func (h *taskLive) publishTo(userID int64, b []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.clients {
		if c.userID != userID {
			continue
		}
		select {
		case c.send <- b:
		default:
			if c.kick != nil {
				go c.kick("Koneksi terlalu lambat, menyambung ulang.")
			}
		}
	}
}

// taskSocket membuka koneksi realtime papan task. Satu koneksi per tab dipakai bersama papan, Arsip, dan detail.
func (s *Server) taskSocket(c *gin.Context) {
	if !wsOriginOK(c) {
		return
	}
	client := &taskLiveClient{userID: currentUser(c).ID, sub: s.viewer(c), send: make(chan []byte, 256)}
	s.serveSocket(c, socketPeer{
		send: client.send,
		// Klien tidak mengirim apa pun selain pong; batas kecil cukup.
		readLimit:  1024,
		register:   func() bool { return s.live.register(client) },
		unregister: func() { s.live.unregister(client) },
		setKick: func(k func(string)) {
			s.live.mu.Lock()
			client.kick = k
			s.live.mu.Unlock()
		},
		tooMany: "Terlalu banyak tab papan task terbuka.",
	})
}

// taskEvent menyiarkan event setelah handler selesai dengan jawaban 2xx. Handler task baru menjawab setelah
// transaksinya commit, jadi rollback, 409 versi basi, dan penolakan hak tidak pernah menghasilkan event.
func (s *Server) taskEvent(aksi string) gin.HandlerFunc {
	return func(c *gin.Context) {
		var before *liveAudience
		if id := c.Param("id"); id != "" {
			a := s.liveAudience(c.Request.Context(), id)
			before = &a
		}
		c.Next()
		if st := c.Writer.Status(); st < 200 || st > 299 {
			return
		}
		id := c.Param("id")
		if v, ok := c.Get(liveTaskKey); ok {
			id, _ = v.(string)
		}
		if id == "" {
			return
		}
		u := currentUser(c)
		tab := c.GetHeader(tabHeader)
		if !tabPattern.MatchString(tab) {
			tab = ""
		}
		s.publishTask(c.Request.Context(), id, aksi, u.ID, u.Name, tab, before)
	}
}

func (s *Server) liveAudience(ctx context.Context, id string) liveAudience {
	r, err := sqlc.New(s.pool).TaskLiveAudience(ctx, id)
	if err != nil {
		return liveAudience{}
	}
	return liveAudience{ok: true, division: r.DivisionID, users: r.Users, borrowDivisions: r.BorrowDivisions}
}

func (s *Server) publishTask(ctx context.Context, id, aksi string, actorID int64, actorName, tab string,
	before *liveAudience) {
	ev := taskEvent{TaskID: id, Aksi: aksi, Pelaku: actorName, PelakuID: actorID, Tab: tab}
	after := s.liveAudience(ctx, id)
	ev.DivisionID = after.division
	if st, err := sqlc.New(s.pool).TaskLiveState(ctx, id); err == nil {
		ev.Version = st.Version
	}
	s.live.publish(ev, before, after, s.now())
}

// RunOccurrences menjalankan ticker kemunculan task berulang dan menyiarkan task baru yang dibuatnya.
func (s *Server) RunOccurrences(ctx context.Context, log *slog.Logger, every time.Duration) {
	s.tasks.RunOccurrenceTicker(ctx, log, every, func(ids []string) {
		for _, id := range ids {
			s.publishTask(ctx, id, aksiBaru, 0, "Sistem", "", nil)
		}
	})
}
