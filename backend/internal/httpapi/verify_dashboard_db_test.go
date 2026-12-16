package httpapi

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"testing"

	"nvm-internal/internal/testdb"
)

// Revisi 74: /api/auth/verify?app=dashboard (forward_auth NVM Launcher) hanya meloloskan Admin dan anggota manusia
// Commerce. Verify tanpa parameter (Studio) tetap meloloskan semua sesi sah. /auth/me membawa aturan yang sama.
func TestVerifyDashboard(t *testing.T) {
	tm := newAksesTeam(t)
	commerce := testdb.Division(t, tm.pool, "Commerce", true)
	if _, err := tm.pool.Exec(context.Background(), `UPDATE users SET division_id = $1 WHERE id = $2`, commerce, tm.cocomID); err != nil {
		t.Fatal(err)
	}
	testdb.User(t, tm.pool, "staf.c", "staff", commerce, true)
	testdb.User(t, tm.pool, "manajer.c", "manager", commerce, true)
	stafC, manC := tm.login(t, "staf.c", testdb.Password), tm.login(t, "manajer.c", testdb.Password)
	for _, c := range []struct {
		name string
		c    *http.Client
		want int
	}{
		{"Admin", tm.admin, http.StatusNoContent},
		{"Staf Commerce", stafC, http.StatusNoContent},
		{"Manajer Commerce", manC, http.StatusNoContent},
		{"Direksi", tm.direksi, http.StatusForbidden},
		{"cocom di Commerce", tm.cocom, http.StatusForbidden},
		{"Manajer Marketing", tm.manA, http.StatusForbidden},
		{"SPV Marketing", tm.spvA, http.StatusForbidden},
		{"Staf Creative", tm.stafB, http.StatusForbidden},
	} {
		res, err := c.c.Get(tm.srv.URL + "/api/auth/verify?app=dashboard")
		if err != nil {
			t.Fatal(err)
		}
		body, _ := io.ReadAll(res.Body)
		res.Body.Close()
		if res.StatusCode != c.want || res.Header.Get("Cache-Control") != "no-store" {
			t.Errorf("%s dashboard: %d %q, mau %d no-store", c.name, res.StatusCode, res.Header.Get("Cache-Control"), c.want)
		}
		if c.want == http.StatusForbidden {
			var e struct {
				Error struct{ Code, Message string } `json:"error"`
			}
			if json.Unmarshal(body, &e) != nil || e.Error.Code != CodeDashboardForbidden || e.Error.Message == "" {
				t.Errorf("%s: galat %s", c.name, body)
			}
			if res.Header.Get("X-NVM-User") != "" {
				t.Errorf("%s: X-NVM-User terkirim pada 403", c.name)
			}
		}
		// Studio (tanpa parameter) tidak ikut dibatasi.
		if code := tm.call(t, c.c, http.MethodGet, "/api/auth/verify", ""); code != http.StatusNoContent {
			t.Errorf("%s studio: %d, mau 204", c.name, code)
		}
		var me struct {
			User struct {
				CanOpenDashboard bool `json:"can_open_dashboard"`
			} `json:"user"`
		}
		if tm.sendJSON(t, c.c, http.MethodGet, "/api/auth/me", "", &me); me.User.CanOpenDashboard != (c.want == http.StatusNoContent) {
			t.Errorf("%s: can_open_dashboard %v", c.name, me.User.CanOpenDashboard)
		}
	}
	// Tanpa sesi tetap 401, supaya Caddy mengarahkan ke halaman login seperti biasa.
	res, err := http.Get(tm.srv.URL + "/api/auth/verify?app=dashboard")
	if err != nil {
		t.Fatal(err)
	}
	res.Body.Close()
	if res.StatusCode != http.StatusUnauthorized {
		t.Errorf("tanpa sesi: %d, mau 401", res.StatusCode)
	}
}
