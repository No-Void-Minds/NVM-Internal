package httpapi

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/coder/websocket"
	"github.com/gin-gonic/gin"

	"nvm-internal/internal/config"
	"nvm-internal/internal/testdb"
)

// clockServer sama dengan startServer, ditambah jam yang bisa digeser, supaya umur sesi bisa diuji tanpa menunggu.
type clockServer struct {
	liveServer
	mu  sync.Mutex
	at  time.Time
	srv *Server
}

func startClockServer(t *testing.T) *clockServer {
	t.Helper()
	gin.SetMode(gin.TestMode)
	pool := testdb.Pool(t)
	division := testdb.Division(t, pool, "Marketing", true)
	cfg := config.Config{AppEnv: "test", JWTSecret: strings.Repeat("x", 32), StorageDir: t.TempDir()}
	r, s, err := New(slog.New(slog.NewTextHandler(io.Discard, nil)), pool, cfg)
	if err != nil {
		t.Fatal(err)
	}
	cs := &clockServer{at: time.Now(), srv: s}
	s.now = func() time.Time {
		cs.mu.Lock()
		defer cs.mu.Unlock()
		return cs.at
	}
	hs := httptest.NewServer(r)
	t.Cleanup(hs.Close)
	cs.liveServer = liveServer{srv: hs, pool: pool, division: division}
	return cs
}

func (c *clockServer) advance(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.at = c.at.Add(d)
}

// serviceTeam: Admin manusia, Manajer, Staf, dan akun layanan uji yang penandanya dinyalakan Admin lewat API.
type serviceTeam struct {
	*clockServer
	admin, manager, staff, service         *http.Client
	adminID, managerID, staffID, serviceID int64
}

func newServiceTeam(t *testing.T) serviceTeam {
	t.Helper()
	cs := startClockServer(t)
	// Revisi 73: menyalakan penanda layanan memindah akun ke Commerce, jadi divisinya harus ada.
	testdb.Division(t, cs.pool, "Commerce", true)
	adminID := testdb.User(t, cs.pool, "admin.uji", "admin", cs.division, true)
	managerID := testdb.User(t, cs.pool, "manajer.uji", "manager", cs.division, true)
	staffID := testdb.User(t, cs.pool, "staf.uji", "staff", cs.division, true)
	serviceID := testdb.User(t, cs.pool, "cocom.uji", "staff", cs.division, true)
	admin := cs.login(t, "admin.uji", testdb.Password)
	if code := cs.call(t, admin, http.MethodPost, fmt.Sprintf("/api/users/%d/service", serviceID), `{"on":true}`); code != http.StatusNoContent {
		t.Fatalf("Admin menyalakan penanda layanan: %d", code)
	}
	return serviceTeam{
		clockServer: cs, admin: admin, adminID: adminID, managerID: managerID, staffID: staffID, serviceID: serviceID,
		manager: cs.login(t, "manajer.uji", testdb.Password),
		staff:   cs.login(t, "staf.uji", testdb.Password),
		service: cs.login(t, "cocom.uji", testdb.Password),
	}
}

func (tm serviceTeam) me(t *testing.T, c *http.Client) int {
	t.Helper()
	return tm.call(t, c, http.MethodGet, "/api/auth/me", "")
}

// Sesi akun layanan tidak berakhir sesudah 9 jam dan cookienya diperpanjang otomatis; sesi akun lain tetap 9 jam
// mutlak; mematikan penanda memberlakukan batas 9 jam lagi.
func TestSesiAkunLayanan(t *testing.T) {
	tm := newServiceTeam(t)
	var me struct {
		User struct {
			Role       string  `json:"role"`
			IsService  bool    `json:"is_service"`
			ServiceIDs []int64 `json:"service_ids"`
		} `json:"user"`
	}
	if code := tm.sendJSON(t, tm.staff, http.MethodGet, "/api/auth/me", "", &me); code != http.StatusOK || me.User.IsService ||
		len(me.User.ServiceIDs) != 1 || me.User.ServiceIDs[0] != tm.serviceID {
		t.Fatalf("/auth/me Staf: %d %+v", code, me.User)
	}
	if tm.sendJSON(t, tm.service, http.MethodGet, "/api/auth/me", "", &me); !me.User.IsService || me.User.Role != "manager" {
		t.Fatalf("/auth/me akun layanan: %+v", me.User)
	}

	tm.advance(10 * time.Hour)
	if code := tm.me(t, tm.staff); code != http.StatusUnauthorized {
		t.Fatalf("Staf sesudah 10 jam: %d, mau 401", code)
	}
	if code := tm.me(t, tm.manager); code != http.StatusUnauthorized {
		t.Fatalf("Manajer sesudah 10 jam: %d, mau 401", code)
	}
	if code := tm.me(t, tm.service); code != http.StatusOK {
		t.Fatalf("akun layanan sesudah 10 jam: %d, mau 200", code)
	}

	// Lewat 24 jam: cookie diterbitkan ulang. Tanpa itu, token login pertama habis di hari ke-400.
	tm.advance(15 * time.Hour)
	req, _ := http.NewRequest(http.MethodGet, tm.liveServer.srv.URL+"/api/auth/me", nil)
	res, err := tm.service.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	_ = res.Body.Close()
	if res.StatusCode != http.StatusOK || !strings.Contains(res.Header.Get("Set-Cookie"), sessionCookie+"=") {
		t.Fatalf("perpanjangan cookie akun layanan: %d, Set-Cookie %q", res.StatusCode, res.Header.Get("Set-Cookie"))
	}
	tm.advance(399 * 24 * time.Hour)
	if code := tm.me(t, tm.service); code != http.StatusOK {
		t.Fatalf("akun layanan 400 hari sesudah login (cookie diperpanjang di hari ke-1): %d, mau 200", code)
	}

	// Mematikan penanda: sesi yang sudah lebih dari 9 jam langsung berakhir.
	admin := tm.login(t, "admin.uji", testdb.Password)
	if code := tm.call(t, admin, http.MethodPost, fmt.Sprintf("/api/users/%d/service", tm.serviceID),
		fmt.Sprintf(`{"on":false,"role":"staff","division_id":%d}`, tm.division)); code != http.StatusNoContent {
		t.Fatalf("Admin mematikan penanda: %d", code)
	}
	if code := tm.me(t, tm.service); code != http.StatusUnauthorized {
		t.Fatalf("akun yang penandanya dimatikan: %d, mau 401", code)
	}
}

// Akses gabungan: akun layanan lolos rute khusus Manajer dan pengelolaan, tetapi tidak status Drive (revisi 73
// jawaban c6: hanya Admin manusia). Admin ikut mengekspor Aktivitas (c2).
func TestAksesGabunganAkunLayanan(t *testing.T) {
	tm := newServiceTeam(t)
	for _, tc := range []struct {
		name string
		c    *http.Client
		path string
		want bool
	}{
		{"akun layanan, status Drive", tm.service, "/api/drive-export/status", false},
		{"Manajer, rute Admin", tm.manager, "/api/drive-export/status", false},
		{"Admin, rute Admin", tm.admin, "/api/drive-export/status", true},
		{"akun layanan, rute Manajer", tm.service, "/api/activities/export?from=2026-12-01&to=2026-12-01", true},
		{"Admin, rute Manajer", tm.admin, "/api/activities/export?from=2026-12-01&to=2026-12-01", true},
		{"akun layanan, rute pengelolaan", tm.service, "/api/users", true},
		{"Staf, rute pengelolaan", tm.staff, "/api/users", false},
	} {
		code := tm.call(t, tc.c, http.MethodGet, tc.path, "")
		if (code != http.StatusForbidden) != tc.want {
			t.Errorf("%s: %d", tc.name, code)
		}
	}
}

// Pagar: akun layanan tidak bisa melakukan apa pun terhadap akun Admin manusia, tidak bisa membuat atau menjadikan
// Admin, dan tidak bisa mengubah peran dirinya; terhadap Staf ia tetap seperti Manajer. Penanda hanya oleh Admin
// manusia, tercatat di audit log.
func TestPagarAkunLayanan(t *testing.T) {
	tm := newServiceTeam(t)
	admin := fmt.Sprintf("/api/users/%d", tm.adminID)
	for _, tc := range []struct{ name, method, path, body string }{
		{"reset password Admin", http.MethodPost, admin + "/reset-password", `{"password":"rahasia-baru-1"}`},
		{"cabut sesi Admin", http.MethodPost, admin + "/revoke-sessions", ""},
		{"nonaktifkan Admin", http.MethodPost, admin + "/deactivate", ""},
		{"buka kunci Admin", http.MethodPost, admin + "/unlock", ""},
		{"ubah profil Admin", http.MethodPut, admin, fmt.Sprintf(`{"name":"Admin Lain","role":"admin","division_id":%d}`, tm.division)},
		{"turunkan Admin", http.MethodPut, admin, fmt.Sprintf(`{"name":"Admin Uji","role":"staff","division_id":%d}`, tm.division)},
		{"jadikan Staf Admin", http.MethodPut, fmt.Sprintf("/api/users/%d", tm.staffID), fmt.Sprintf(`{"name":"Staf Uji","role":"admin","division_id":%d}`, tm.division)},
		{"buat akun Admin", http.MethodPost, "/api/users", fmt.Sprintf(`{"name":"Admin Baru","username":"admin.baru","role":"admin","division_id":%d,"password":"rahasia-baru-1"}`, tm.division)},
		{"ubah peran sendiri", http.MethodPut, fmt.Sprintf("/api/users/%d", tm.serviceID), fmt.Sprintf(`{"name":"Cocom","role":"staff","division_id":%d}`, tm.division)},
		{"penanda layanan", http.MethodPost, fmt.Sprintf("/api/users/%d/service", tm.staffID), `{"on":true}`},
	} {
		if code := tm.call(t, tm.service, tc.method, tc.path, tc.body); code != http.StatusForbidden {
			t.Errorf("akun layanan %s: %d, mau 403", tc.name, code)
		}
	}
	var active bool
	if err := tm.pool.QueryRow(context.Background(), `SELECT is_active FROM users WHERE id = $1`, tm.adminID).Scan(&active); err != nil || !active {
		t.Fatalf("Admin harus tetap aktif: %v %v", active, err)
	}
	if code := tm.me(t, tm.admin); code != http.StatusOK {
		t.Fatalf("sesi Admin harus utuh: %d", code)
	}
	// Terhadap Staf pun ditolak: akun layanan hanya lihat (revisi 68).
	staff := fmt.Sprintf("/api/users/%d", tm.staffID)
	if code := tm.call(t, tm.service, http.MethodPut, staff, fmt.Sprintf(`{"name":"Staf Ganti","role":"staff","division_id":%d}`, tm.division)); code != http.StatusForbidden {
		t.Errorf("akun layanan ubah Staf: %d, mau 403 (revisi 68: hanya lihat)", code)
	}
	if code := tm.call(t, tm.service, http.MethodPost, staff+"/reset-password", `{"password":"rahasia-baru-1"}`); code != http.StatusForbidden {
		t.Errorf("akun layanan reset Staf: %d, mau 403", code)
	}
	// Penanda (revisi 61): Admin dan Manajer manusia boleh, akun layanan dan akun sendiri ditolak 403, Staf ditolak,
	// dan setiap perubahan tercatat dengan pelakunya.
	if code := tm.call(t, tm.manager, http.MethodPost, staff+"/service", `{"on":true}`); code != http.StatusNoContent {
		t.Errorf("Manajer menyalakan penanda: %d, mau 204", code)
	}
	// Mematikan wajib membawa peran dan divisi (revisi 63); tanpa itu 400.
	if code := tm.call(t, tm.manager, http.MethodPost, staff+"/service", `{"on":false}`); code != http.StatusBadRequest {
		t.Errorf("Manajer mematikan penanda tanpa peran: %d, mau 400", code)
	}
	if code := tm.call(t, tm.manager, http.MethodPost, staff+"/service", fmt.Sprintf(`{"on":false,"role":"staff","division_id":%d}`, tm.division)); code != http.StatusNoContent {
		t.Errorf("Manajer mematikan penanda: %d, mau 204", code)
	}
	for _, tc := range []struct {
		name string
		c    *http.Client
		path string
	}{
		{"Admin menandai dirinya", tm.admin, admin + "/service"},
		{"Manajer menandai dirinya", tm.manager, fmt.Sprintf("/api/users/%d/service", tm.managerID)},
		{"akun layanan mematikan penandanya", tm.service, fmt.Sprintf("/api/users/%d/service", tm.serviceID)},
		{"akun layanan mengubah penanda Staf", tm.service, staff + "/service"},
	} {
		if code := tm.call(t, tc.c, http.MethodPost, tc.path, `{"on":true}`); code != http.StatusForbidden {
			t.Errorf("%s: %d, mau 403", tc.name, code)
		}
	}
	testdb.User(t, tm.pool, "staf.lain", "staff", tm.division, true)
	stafLain := tm.login(t, "staf.lain", testdb.Password)
	if code := tm.call(t, stafLain, http.MethodPost, staff+"/service", `{"on":true}`); code != http.StatusForbidden {
		t.Errorf("Staf mengubah penanda: %d, mau 403", code)
	}
	audit := func(action string, actor int64, target int64) int {
		var n int
		if err := tm.pool.QueryRow(context.Background(),
			`SELECT count(*) FROM audit_logs WHERE action = $1 AND entity_id = $2 AND user_id = $3`,
			action, fmt.Sprint(target), actor).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	if n := audit("user_service_on", tm.adminID, tm.serviceID); n != 1 {
		t.Errorf("audit user_service_on oleh Admin: %d", n)
	}
	if on, off := audit("user_service_on", tm.managerID, tm.staffID), audit("user_service_off", tm.managerID, tm.staffID); on != 1 || off != 1 {
		t.Errorf("audit penanda oleh Manajer: on %d off %d", on, off)
	}
}

// Cabut semua sesi: REST langsung 401, WebSocket task dan Whiteboard akun itu tertutup seketika (4401), tanpa
// menunggu pemeriksaan ulang 60 detik. Berlaku juga untuk akun layanan.
func TestCabutSemuaSesi(t *testing.T) {
	tm := newServiceTeam(t)
	for _, target := range []struct {
		name string
		c    *http.Client
		id   int64
	}{{"Staf", tm.staff, tm.staffID}, {"akun layanan", tm.service, tm.serviceID}} {
		tasks, _, err := tm.dialTasks(t, target.c, tm.liveServer.srv.URL)
		if err != nil {
			t.Fatalf("%s: WebSocket task %v", target.name, err)
		}
		wb, _, err := tm.dialWb(t, target.c, tm.liveServer.srv.URL)
		if err != nil {
			t.Fatalf("%s: WebSocket Whiteboard %v", target.name, err)
		}
		// Papan divisinya sendiri: akun layanan di Commerce tidak membuka papan divisi lain (revisi 73 keputusan 9).
		wsSend(t, wb, map[string]any{"t": "join", "board": tm.wbHome(t, target.c)})
		wsWait(t, wb, "joined")
		start := time.Now()
		if code := tm.call(t, tm.manager, http.MethodPost, fmt.Sprintf("/api/users/%d/revoke-sessions", target.id), ""); code != http.StatusNoContent {
			t.Fatalf("%s: cabut sesi %d", target.name, code)
		}
		for name, conn := range map[string]*websocket.Conn{"task": tasks, "Whiteboard": wb} {
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			for {
				_, _, err := conn.Read(ctx)
				if err == nil {
					continue
				}
				var ce websocket.CloseError
				if !errors.As(err, &ce) || ce.Code != CloseSession {
					t.Fatalf("%s: WebSocket %s berakhir dengan %v, mau 4401", target.name, name, err)
				}
				break
			}
			cancel()
		}
		if d := time.Since(start); d > 5*time.Second {
			t.Fatalf("%s: koneksi tertutup sesudah %v, mau seketika", target.name, d)
		}
		if code := tm.me(t, target.c); code != http.StatusUnauthorized {
			t.Fatalf("%s: REST sesudah dicabut %d, mau 401", target.name, code)
		}
	}
}
