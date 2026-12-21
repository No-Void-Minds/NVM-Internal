package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
)

// Revisi 77: tautan Dashboard per divisi. Hak ubah: Admin semua divisi, Manajer manusia divisinya, Direksi divisi
// Direksi; akun layanan, SPV, Staf, dan Manajer divisi lain ditolak. Validasi hanya https dengan host, maksimal 2000.
func TestDashboardDivisiR77(t *testing.T) {
	tm := newAksesTeam(t)
	ctx := context.Background()
	var dir int64
	if err := tm.pool.QueryRow(ctx, `SELECT division_id FROM users WHERE id = $1`, tm.direksiID).Scan(&dir); err != nil {
		t.Fatal(err)
	}
	put := func(c *http.Client, division int64, url string) int {
		t.Helper()
		return tm.call(t, c, http.MethodPut, fmt.Sprintf("/api/divisions/%d/dashboard", division), fmt.Sprintf(`{"url":%q}`, url))
	}
	a, b := tm.division, tm.divB

	for _, c := range []struct {
		name     string
		c        *http.Client
		division int64
		want     int
	}{
		{"Manajer divisinya", tm.manA, a, http.StatusOK},
		{"Manajer divisi lain", tm.manA, b, http.StatusForbidden},
		{"Manajer B ke divisi A", tm.manB, a, http.StatusForbidden},
		{"akun layanan di divisi A", tm.cocom, a, http.StatusForbidden},
		{"SPV divisinya", tm.spvA, a, http.StatusForbidden},
		{"Staf divisinya", tm.stafA, a, http.StatusForbidden},
		{"Direksi divisi Direksi", tm.direksi, dir, http.StatusOK},
		{"Direksi divisi lain", tm.direksi, a, http.StatusForbidden},
		{"Admin divisi lain", tm.admin, b, http.StatusOK},
		{"divisi tidak ada", tm.admin, 999999, http.StatusNotFound},
	} {
		if code := put(c.c, c.division, "https://docs.google.com/spreadsheets/d/abc"); code != c.want {
			t.Errorf("%s: %d, mau %d", c.name, code, c.want)
		}
		// Baca untuk Pengaturan mengikuti hak yang sama.
		if c.want != http.StatusNotFound {
			if code := tm.call(t, c.c, http.MethodGet, fmt.Sprintf("/api/divisions/%d/dashboard", c.division), ""); code != c.want {
				t.Errorf("%s baca: %d, mau %d", c.name, code, c.want)
			}
		}
	}

	for _, bad := range []string{
		"javascript:alert(1)", "JavaScript:alert(1)", "http://docs.google.com/x", "data:text/html,<b>x</b>",
		"ftp://contoh.id/x", "https://", "https:///jalur", "https:contoh.id", "docs.google.com/x",
		"https://contoh.id/a b", "https://contoh.id/" + strings.Repeat("a", 2000),
	} {
		if code := put(tm.manA, a, bad); code != http.StatusBadRequest {
			t.Errorf("tautan %.40q: %d, mau 400", bad, code)
		}
	}
	var got struct {
		URL string `json:"url"`
	}
	if code := tm.sendJSON(t, tm.manA, http.MethodPut, fmt.Sprintf("/api/divisions/%d/dashboard", a),
		`{"url":"  https://Looker.example.id/d/1  "}`, &got); code != http.StatusOK || got.URL != "https://Looker.example.id/d/1" {
		t.Errorf("tautan dirapikan: %d %q", code, got.URL)
	}

	type meUser struct {
		ShowDashboard    bool   `json:"show_dashboard"`
		DashboardURL     string `json:"dashboard_url"`
		CanEditDashboard bool   `json:"can_edit_dashboard"`
		CanOpenLauncher  bool   `json:"can_open_launcher"`
	}
	me := func(c *http.Client) meUser {
		t.Helper()
		var out struct {
			User meUser `json:"user"`
		}
		tm.sendJSON(t, c, http.MethodGet, "/api/auth/me", "", &out)
		return out.User
	}
	for _, c := range []struct {
		name string
		c    *http.Client
		want meUser
	}{
		{"Staf A", tm.stafA, meUser{true, "https://Looker.example.id/d/1", false, false}},
		{"Manajer A", tm.manA, meUser{true, "https://Looker.example.id/d/1", true, false}},
		{"Staf B", tm.stafB, meUser{true, "https://docs.google.com/spreadsheets/d/abc", false, false}},
		{"Direksi", tm.direksi, meUser{true, "https://docs.google.com/spreadsheets/d/abc", true, false}},
		{"Admin", tm.admin, meUser{true, "", true, true}},
		{"akun layanan", tm.cocom, meUser{false, "", false, false}},
	} {
		if got := me(c.c); got != c.want {
			t.Errorf("%s /me: %+v, mau %+v", c.name, got, c.want)
		}
	}

	// Dikosongkan lagi boleh; setiap perubahan tercatat dengan nilai lama dan baru.
	if code := put(tm.manA, a, ""); code != http.StatusOK {
		t.Fatalf("kosongkan: %d", code)
	}
	if u := me(tm.stafA); u.DashboardURL != "" {
		t.Errorf("setelah dikosongkan: %q", u.DashboardURL)
	}
	rows, err := tm.pool.Query(ctx, `SELECT old_value->>'dashboard_url', new_value->>'dashboard_url' FROM audit_logs
		WHERE action = 'division_dashboard_changed' AND entity_id = $1 ORDER BY id`, fmt.Sprint(a))
	if err != nil {
		t.Fatal(err)
	}
	var trail []string
	for rows.Next() {
		var o, n string
		if err := rows.Scan(&o, &n); err != nil {
			t.Fatal(err)
		}
		trail = append(trail, o+">"+n)
	}
	rows.Close()
	want := []string{
		">https://docs.google.com/spreadsheets/d/abc",
		"https://docs.google.com/spreadsheets/d/abc>https://Looker.example.id/d/1",
		"https://Looker.example.id/d/1>",
	}
	if strings.Join(trail, "|") != strings.Join(want, "|") {
		t.Errorf("audit: %q, mau %q", trail, want)
	}
}
