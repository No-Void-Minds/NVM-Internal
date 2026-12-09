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

// Revisi 64 N2: permintaan lewat API. can_request dan can_resolve dari server, 201, 409, 403, 400, 404, tolak, dan
// keadaan permintaan di item lonceng penanggap dan peminta.
func TestPermintaanLewatAPI(t *testing.T) {
	s := startNotifyServer(t)
	testdb.User(t, s.pool, "manajer.a", "manager", s.division, true)
	picID := testdb.User(t, s.pool, "staf.a", "staff", s.division, true)
	testdb.User(t, s.pool, "staf.b", "staff", s.division, true)
	manager := s.login(t, "manajer.a", testdb.Password)
	pic := s.login(t, "staf.a", testdb.Password)
	other := s.login(t, "staf.b", testdb.Password)

	var created struct {
		ID string `json:"id"`
	}
	body := fmt.Sprintf(`{"title":"Brosur","urgency":"low","pic_ids":[%d]}`, picID)
	if code := s.sendJSON(t, manager, http.MethodPost, "/api/tasks", body, &created); code != http.StatusCreated {
		t.Fatalf("buat task: %d", code)
	}
	type detail struct {
		Task struct {
			CanRequest []string `json:"can_request"`
			Requests   []struct {
				ID         int64  `json:"id"`
				Status     string `json:"status"`
				CanResolve bool   `json:"can_resolve"`
			} `json:"requests"`
			History []struct {
				Action string `json:"action"`
			} `json:"history"`
		} `json:"task"`
	}
	get := func(c *http.Client) detail {
		t.Helper()
		var d detail
		if code := s.sendJSON(t, c, http.MethodGet, "/api/tasks/"+created.ID, "", &d); code != 200 {
			t.Fatalf("detail: %d", code)
		}
		return d
	}
	if d := get(pic); fmt.Sprint(d.Task.CanRequest) != "[check delete]" {
		t.Fatalf("can_request PIC: %v", d.Task.CanRequest)
	}
	if d := get(other); len(d.Task.CanRequest) != 0 {
		t.Fatalf("can_request bukan PIC: %v", d.Task.CanRequest)
	}
	if d := get(manager); len(d.Task.CanRequest) != 0 {
		t.Fatalf("can_request pembuat: %v", d.Task.CanRequest)
	}
	path := "/api/tasks/" + created.ID + "/requests"
	for _, tc := range []struct {
		c    *http.Client
		body string
		want int
	}{
		{other, `{"kind":"check","reason":"cek"}`, http.StatusForbidden},
		{pic, `{"kind":"check","reason":" "}`, http.StatusBadRequest},
		{pic, `{"kind":"check","reason":"Sudah siap dicek"}`, http.StatusCreated},
		{pic, `{"kind":"check","reason":"lagi"}`, http.StatusConflict},
	} {
		if code := s.call(t, tc.c, http.MethodPost, path, tc.body); code != tc.want {
			t.Fatalf("%s: %d, mau %d", tc.body, code, tc.want)
		}
	}
	d := get(pic)
	if fmt.Sprint(d.Task.CanRequest) != "[delete]" || len(d.Task.Requests) != 1 || d.Task.Requests[0].CanResolve {
		t.Fatalf("detail PIC sesudah meminta: %+v", d.Task)
	}
	rid := d.Task.Requests[0].ID
	if d := get(manager); !d.Task.Requests[0].CanResolve {
		t.Fatalf("pembuat tidak bisa menanggapi")
	}

	var l struct {
		Items []struct {
			Kind    string `json:"kind"`
			Request *struct {
				Status      string  `json:"status"`
				Reason      string  `json:"reason"`
				ResolveNote *string `json:"resolve_note"`
				CanResolve  bool    `json:"can_resolve"`
			} `json:"request"`
		} `json:"items"`
	}
	s.sendJSON(t, manager, http.MethodGet, "/api/notifications", "", &l)
	if len(l.Items) == 0 || l.Items[0].Kind != "request_check" || l.Items[0].Request == nil ||
		!l.Items[0].Request.CanResolve || l.Items[0].Request.Reason != "Sudah siap dicek" {
		t.Fatalf("lonceng penanggap: %+v", l.Items)
	}

	reject := func(c *http.Client, id, body string) int {
		return s.call(t, c, http.MethodPost, path+"/"+id+"/reject", body)
	}
	if code := reject(manager, "abc", `{"reason":"x"}`); code != http.StatusNotFound {
		t.Fatalf("id permintaan rusak: %d", code)
	}
	if code := reject(manager, "999999", `{"reason":"x"}`); code != http.StatusNotFound {
		t.Fatalf("permintaan tidak ada: %d", code)
	}
	if code := reject(pic, fmt.Sprint(rid), `{"reason":"x"}`); code != http.StatusForbidden {
		t.Fatalf("peminta menolak sendiri: %d", code)
	}
	if code := reject(manager, fmt.Sprint(rid), `{"reason":"Belum ada foto produk"}`); code != http.StatusNoContent {
		t.Fatalf("tolak: %d", code)
	}
	if code := reject(manager, fmt.Sprint(rid), `{"reason":"lagi"}`); code != http.StatusConflict {
		t.Fatalf("tolak dua kali: %d", code)
	}
	s.sendJSON(t, pic, http.MethodGet, "/api/notifications", "", &l)
	if len(l.Items) == 0 || l.Items[0].Kind != "request_rejected" || l.Items[0].Request == nil ||
		l.Items[0].Request.CanResolve || l.Items[0].Request.ResolveNote == nil || *l.Items[0].Request.ResolveNote != "Belum ada foto produk" {
		t.Fatalf("lonceng peminta: %+v", l.Items)
	}
	s.sendJSON(t, manager, http.MethodGet, "/api/notifications", "", &l)
	if l.Items[0].Request.CanResolve || l.Items[0].Request.Status != "rejected" {
		t.Fatalf("lonceng penanggap sesudah ditolak: %+v", l.Items[0].Request)
	}
	actions := map[string]bool{}
	for _, h := range get(pic).Task.History {
		actions[h.Action] = true
	}
	if !actions["task_request_created"] || !actions["task_request_rejected"] {
		t.Fatalf("riwayat task tanpa permintaan: %v", actions)
	}
}

// Revisi 64 N4: pengaturan notifikasi per orang. Bawaan semua aktif, jenis tidak dikenal 400, simpan berurutan tanpa
// duplikat, dan hanya milik sendiri.
func TestPengaturanNotifikasi(t *testing.T) {
	s := startServer(t)
	testdb.User(t, s.pool, "staf.a", "staff", s.division, true)
	testdb.User(t, s.pool, "staf.b", "staff", s.division, true)
	a := s.login(t, "staf.a", testdb.Password)
	b := s.login(t, "staf.b", testdb.Password)
	type settings struct {
		Muted    []string `json:"push_muted_kinds"`
		Reminder *bool    `json:"reminder_enabled"`
	}
	read := func(c *http.Client) settings {
		t.Helper()
		var out settings
		if code := s.sendJSON(t, c, http.MethodGet, "/api/notifications/settings", "", &out); code != 200 {
			t.Fatalf("baca: %d", code)
		}
		return out
	}
	if got := read(a); got.Muted == nil || len(got.Muted) != 0 || got.Reminder == nil || !*got.Reminder {
		t.Fatalf("bawaan: %+v", got)
	}
	for _, body := range []string{
		`{"push_muted_kinds":["pic_task","bukan_jenis"],"reminder_enabled":true}`,
		`{"push_muted_kinds":["pic_task"]}`,
		`{"reminder_enabled":false}`,
	} {
		if code, out := s.rawSend(t, a, http.MethodPut, "/api/notifications/settings", body); code != 400 {
			t.Errorf("%s: %d %s", body, code, out)
		}
	}
	body := `{"push_muted_kinds":["reminder_stale","pic_task","reminder_stale"],"reminder_enabled":false}`
	if code := s.call(t, a, http.MethodPut, "/api/notifications/settings", body); code != 200 {
		t.Fatalf("simpan: %d", code)
	}
	if got := read(a); fmt.Sprint(got.Muted) != "[pic_task reminder_stale]" || *got.Reminder {
		t.Errorf("tersimpan: %+v", got)
	}
	if got := read(b); len(got.Muted) != 0 || !*got.Reminder {
		t.Errorf("pengaturan orang lain ikut berubah: %+v", got)
	}
	if code := s.call(t, a, http.MethodPut, "/api/notifications/settings", `{"push_muted_kinds":[],"reminder_enabled":true}`); code != 200 {
		t.Fatalf("ubah lagi: %d", code)
	}
	if got := read(a); len(got.Muted) != 0 || !*got.Reminder {
		t.Errorf("ubah lagi: %+v", got)
	}
}
