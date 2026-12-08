package httpapi

import "sync"

// userSockets mencatat cara menutup setiap koneksi WebSocket (papan task dan Whiteboard) per pengguna, supaya
// pencabutan sesi, nonaktif, dan reset password memutus koneksi yang sedang terbuka seketika (revisi 60). Tanpa
// ini koneksi baru tertutup di pemeriksaan ulang sesi berikutnya, paling lambat wsRecheck.
type userSockets struct {
	mu   sync.Mutex
	next uint64
	by   map[int64]map[uint64]func()
}

func newUserSockets() *userSockets {
	return &userSockets{by: map[int64]map[uint64]func(){}}
}

// add mendaftarkan penutup koneksi milik userID dan mengembalikan fungsi untuk melepasnya saat koneksi selesai.
func (u *userSockets) add(userID int64, closeFn func()) func() {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.next++
	id := u.next
	if u.by[userID] == nil {
		u.by[userID] = map[uint64]func(){}
	}
	u.by[userID][id] = closeFn
	return func() {
		u.mu.Lock()
		defer u.mu.Unlock()
		delete(u.by[userID], id)
		if len(u.by[userID]) == 0 {
			delete(u.by, userID)
		}
	}
}

// close menutup semua koneksi userID. Penutupnya dipanggil di luar kunci (masing-masing melepas dirinya lewat fungsi
// dari add yang juga mengambil kunci ini) dan di goroutine sendiri, karena jabat tangan penutupan WebSocket bisa
// menunggu beberapa detik dan permintaan yang mencabut sesi tidak perlu ikut menunggu.
func (u *userSockets) close(userID int64) {
	u.mu.Lock()
	fns := make([]func(), 0, len(u.by[userID]))
	for _, f := range u.by[userID] {
		fns = append(fns, f)
	}
	u.mu.Unlock()
	for _, f := range fns {
		go f()
	}
}
