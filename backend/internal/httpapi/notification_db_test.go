package httpapi

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"

	"nvm-internal/internal/config"
	"nvm-internal/internal/testdb"
)

// startNotifyServer sama dengan startServer, ditambah pendengar pg_notify seperti di main.
func startNotifyServer(t *testing.T) liveServer {
	t.Helper()
	gin.SetMode(gin.TestMode)
	pool := testdb.Pool(t)
	division := testdb.Division(t, pool, "Marketing", true)
	cfg := config.Config{AppEnv: "test", JWTSecret: strings.Repeat("x", 32), StorageDir: t.TempDir()}
	log := slog.New(slog.NewTextHandler(io.Discard, nil))
	r, s, err := New(log, pool, cfg)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { s.RunNotifyListener(ctx, log); close(done) }()
	srv := httptest.NewServer(r)
	t.Cleanup(func() { srv.Close(); cancel(); <-done })
	return liveServer{srv: srv, pool: pool, division: division}
}

// nextNotif melewati event task dan mengembalikan pesan lonceng berikutnya, atau nil.
func nextNotif(ch chan map[string]any, wait time.Duration) map[string]any {
	deadline := time.After(wait)
	for {
		select {
		case m := <-ch:
			if m["t"] == "notif" {
				return m
			}
		case <-deadline:
			return nil
		}
	}
}

type notifList struct {
	Items []struct {
		ID      int64  `json:"id"`
		Kind    string `json:"kind"`
		TaskID  string `json:"task_id"`
		Title   string `json:"task_title"`
		Actor   string `json:"actor_name"`
		Read    bool   `json:"read"`
		Deleted bool   `json:"task_deleted"`
	} `json:"items"`
	Unread int    `json:"unread"`
	Next   *int64 `json:"next_before"`
}

// Revisi 64 N1: lonceng. Jumlah belum dibaca dikirim lewat /tasks/ws hanya ke penerimanya setelah commit, daftar
// dimuat bertahap, notifikasi orang lain 404, tandai dibaca per item dan semua.
func TestNotifikasiLonceng(t *testing.T) {
	s := startNotifyServer(t)
	ctx := context.Background()
	testdb.User(t, s.pool, "manajer.a", "manager", s.division, true)
	picID := testdb.User(t, s.pool, "staf.a", "staff", s.division, true)
	testdb.User(t, s.pool, "staf.b", "staff", s.division, true)
	manager := s.login(t, "manajer.a", testdb.Password)
	pic := s.login(t, "staf.a", testdb.Password)
	other := s.login(t, "staf.b", testdb.Password)

	picConn, _, err := s.dialTasks(t, pic, s.srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	otherConn, _, err := s.dialTasks(t, other, s.srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	picEv, otherEv := events(t, picConn), events(t, otherConn)
	time.Sleep(200 * time.Millisecond)

	body := fmt.Sprintf(`{"title":"Foto katalog","urgency":"high","pic_ids":[%d]}`, picID)
	var created struct {
		ID string `json:"id"`
	}
	if code := s.sendJSON(t, manager, http.MethodPost, "/api/tasks", body, &created); code != http.StatusCreated {
		t.Fatalf("buat task: %d", code)
	}
	m := nextNotif(picEv, 3*time.Second)
	if m == nil || m["unread"] != float64(1) {
		t.Fatalf("PIC tidak menerima jumlah belum dibaca 1 lewat WebSocket: %v", m)
	}
	if m := nextNotif(otherEv, 500*time.Millisecond); m != nil {
		t.Fatalf("Staf lain menerima pesan lonceng orang lain: %v", m)
	}

	var l notifList
	if code := s.sendJSON(t, pic, http.MethodGet, "/api/notifications", "", &l); code != 200 {
		t.Fatalf("daftar: %d", code)
	}
	if len(l.Items) != 1 || l.Items[0].Kind != "pic_task" || l.Items[0].TaskID != created.ID ||
		l.Items[0].Title != "Foto katalog" || l.Items[0].Actor != "manajer.a" || l.Items[0].Read || l.Unread != 1 {
		t.Fatalf("isi daftar: %+v", l)
	}
	nid := l.Items[0].ID
	if code := s.call(t, other, http.MethodPost, fmt.Sprintf("/api/notifications/%d/read", nid), ""); code != http.StatusNotFound {
		t.Fatalf("membaca notifikasi orang lain: %d, mau 404", code)
	}
	if code := s.call(t, pic, http.MethodPost, fmt.Sprintf("/api/notifications/%d/read", nid), ""); code != http.StatusNoContent {
		t.Fatalf("tandai dibaca: %d", code)
	}
	if m := nextNotif(picEv, 3*time.Second); m == nil || m["unread"] != float64(0) {
		t.Fatalf("tab lain milik PIC tidak menerima jumlah 0: %v", m)
	}
	if code := s.call(t, manager, http.MethodGet, "/api/notifications?limit=51", ""); code != http.StatusBadRequest {
		t.Fatalf("limit 51: %d, mau 400", code)
	}
	if code := s.call(t, manager, http.MethodGet, "/api/notifications?before=abc", ""); code != http.StatusBadRequest {
		t.Fatalf("before abc: %d, mau 400", code)
	}

	// 25 notifikasi tambahan: halaman pertama 20, halaman kedua 6, tanpa halaman berikutnya.
	if _, err := s.pool.Exec(ctx, `INSERT INTO notifications (user_id, kind, task_id)
		SELECT $1, 'task_ready', $2 FROM generate_series(1, 25)`, picID, created.ID); err != nil {
		t.Fatal(err)
	}
	var p1, p2 notifList
	s.sendJSON(t, pic, http.MethodGet, "/api/notifications", "", &p1)
	if len(p1.Items) != 20 || p1.Next == nil || p1.Unread != 25 {
		t.Fatalf("halaman 1: %d item, next %v, unread %d", len(p1.Items), p1.Next, p1.Unread)
	}
	s.sendJSON(t, pic, http.MethodGet, fmt.Sprintf("/api/notifications?before=%d", *p1.Next), "", &p2)
	if len(p2.Items) != 6 || p2.Next != nil || p2.Items[0].ID >= *p1.Next {
		t.Fatalf("halaman 2: %d item, next %v", len(p2.Items), p2.Next)
	}
	if code := s.call(t, pic, http.MethodPost, "/api/notifications/read-all", ""); code != http.StatusNoContent {
		t.Fatalf("tandai semua: %d", code)
	}
	var after notifList
	s.sendJSON(t, pic, http.MethodGet, "/api/notifications?limit=1", "", &after)
	if after.Unread != 0 {
		t.Fatalf("belum dibaca setelah tandai semua: %d", after.Unread)
	}

	// Task terhapus tetap tampil sebagai terhapus, bukan hilang dari daftar.
	if _, err := s.pool.Exec(ctx, `UPDATE tasks SET is_deleted = true WHERE id = $1`, created.ID); err != nil {
		t.Fatal(err)
	}
	s.sendJSON(t, pic, http.MethodGet, "/api/notifications?limit=1", "", &after)
	if len(after.Items) != 1 || !after.Items[0].Deleted {
		t.Fatalf("task terhapus: %+v", after.Items)
	}
}
