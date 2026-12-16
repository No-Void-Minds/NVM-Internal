package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

// Revisi 73, audit akses per peran lewat API (docs/direksi.md bagian 4): Direksi tidak menyentuh Aktivitas, Status,
// Hub, papan divisi lain, dan log Aktivitas; membaca task divisi lain tanpa mengubahnya; task Direksi hanya ke
// Manajer dan hanya terlihat PIC-nya. cocom tidak melihat Status. Admin lolos semuanya.
func TestAksesR73PerPeran(t *testing.T) {
	tm := newAksesTeam(t)
	ctx := context.Background()
	for _, tc := range []struct {
		name string
		c    *http.Client
		path string
		want int
	}{
		{"Direksi Aktivitas", tm.direksi, "/api/activities?date=2026-12-11", http.StatusForbidden},
		{"Direksi Aktivitas saya", tm.direksi, "/api/activities/me?date=2026-12-11", http.StatusForbidden},
		{"Direksi ekspor Aktivitas", tm.direksi, "/api/activities/export?from=2026-12-07&to=2026-12-11", http.StatusForbidden},
		{"Direksi status Drive", tm.direksi, "/api/drive-export/status", http.StatusForbidden},
		{"cocom status Drive", tm.cocom, "/api/drive-export/status", http.StatusForbidden},
		{"Manajer status Drive", tm.manA, "/api/drive-export/status", http.StatusForbidden},
		{"Admin status Drive", tm.admin, "/api/drive-export/status", http.StatusOK},
		{"Admin ekspor Aktivitas", tm.admin, "/api/activities/export?from=2026-12-07&to=2026-12-11", http.StatusOK},
		{"cocom Hub", tm.cocom, "/api/whiteboard/boards/root", http.StatusOK},
		{"Admin Hub", tm.admin, "/api/whiteboard/boards/root", http.StatusOK},
		{"Direksi Arsip semua divisi", tm.direksi, "/api/archive", http.StatusOK},
		{"Direksi Timeline Creative", tm.direksi, fmt.Sprintf("/api/timeline/events?month=2026-12&division=%d", tm.divB), http.StatusOK},
	} {
		if code := tm.call(t, tc.c, http.MethodGet, tc.path, ""); code != tc.want {
			t.Errorf("%s: %d, mau %d", tc.name, code, tc.want)
		}
	}

	// Whiteboard: Direksi dialihkan ke Papan Direksi, bukan Hub, dan tidak membuka papan Marketing.
	direksiHome, marketingHome := tm.wbHome(t, tm.direksi), tm.wbHome(t, tm.stafA)
	if direksiHome == marketingHome {
		t.Fatal("Direksi dialihkan ke papan Marketing")
	}
	if code, body := tm.rawSend(t, tm.direksi, http.MethodGet, "/api/whiteboard/boards/"+direksiHome, ""); code != http.StatusOK ||
		!strings.Contains(body, `"title":"Papan Direksi"`) {
		t.Errorf("Direksi membuka Papan Direksi: %d %s", code, body)
	}
	if code := tm.call(t, tm.direksi, http.MethodGet, "/api/whiteboard/boards/"+marketingHome, ""); code != http.StatusForbidden && code != http.StatusNotFound {
		t.Errorf("Direksi membuka papan Marketing: %d, mau 403 atau 404", code)
	}
	if code := tm.call(t, tm.direksi, http.MethodPost, "/api/whiteboard/boards/"+marketingHome+"/cards", `{"kind":"note","x":0,"y":0,"w":240,"h":160}`); code < 400 {
		t.Errorf("Direksi menulis di papan Marketing: %d", code)
	}

	// Audit D6: berkas papan Marketing lewat id langsung, WS join papan Marketing dan Hub, pencarian, dan berkas
	// Aktivitas tertutup untuk Direksi.
	fileA := tm.wbUpload(t, tm.manA, marketingHome)
	for _, p := range []string{"/api/whiteboard/files/" + fileA, "/api/whiteboard/files/" + fileA + "?thumb=1"} {
		if code := tm.call(t, tm.direksi, http.MethodGet, p, ""); code != http.StatusNotFound {
			t.Errorf("Direksi %s: %d, mau 404", p, code)
		}
	}
	var hub string
	if err := tm.pool.QueryRow(context.Background(), `SELECT id::text FROM wb_boards WHERE is_root`).Scan(&hub); err != nil {
		t.Fatal(err)
	}
	ws, _, err := tm.dialWb(t, tm.direksi, tm.srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	for _, b := range []string{marketingHome, hub} {
		wsSend(t, ws, map[string]any{"t": "join", "board": b})
		if m := wsWait(t, ws, "no_access"); m["board"] != b {
			t.Errorf("Direksi WS join %s: %v", b, m)
		}
	}
	if code, b := tm.rawSend(t, tm.direksi, http.MethodGet, "/api/whiteboard/search?q=logo", ""); code != http.StatusOK ||
		strings.Contains(b, fileA) || strings.Contains(b, marketingHome) {
		t.Errorf("pencarian Direksi membuka papan Marketing: %d %s", code, b)
	}
	if code := tm.call(t, tm.direksi, http.MethodGet, "/api/activities/files/1", ""); code != http.StatusForbidden {
		t.Errorf("Direksi berkas Aktivitas: %d, mau 403", code)
	}

	// Task divisi lain: terbaca, tidak bisa diubah atau dipindah.
	id := tm.newTaskB(t, "Brief Creative")
	if code := tm.call(t, tm.direksi, http.MethodGet, "/api/tasks/"+id, ""); code != http.StatusOK {
		t.Errorf("Direksi membaca task Creative: %d", code)
	}
	for _, w := range []struct{ method, path, body string }{
		{http.MethodPut, "/api/tasks/" + id, fmt.Sprintf(`{"version":1,"title":"Ganti","urgency":"low","pic_ids":[%d]}`, tm.stafBID)},
		{http.MethodPost, "/api/tasks/" + id + "/move", `{"version":1,"to":"on_progress"}`},
		{http.MethodDelete, "/api/tasks/" + id + "?version=1", ""},
	} {
		if code := tm.call(t, tm.direksi, w.method, w.path, w.body); code != http.StatusForbidden {
			t.Errorf("Direksi %s %s: %d, mau 403", w.method, w.path, code)
		}
	}

	// Task Direksi ke Manajer Creative: terlihat Manajer PIC dengan from_direksi, tidak terlihat Staf.
	var created struct {
		ID string `json:"id"`
	}
	body := fmt.Sprintf(`{"title":"Target kuartal","urgency":"high","pic_ids":[%d]}`, tm.manBID)
	if code := tm.sendJSON(t, tm.direksi, http.MethodPost, "/api/tasks", body, &created); code != http.StatusCreated {
		t.Fatalf("Direksi membuat task ke Manajer: %d", code)
	}
	body = fmt.Sprintf(`{"title":"Ke Staf","urgency":"high","pic_ids":[%d]}`, tm.stafBID)
	if code := tm.call(t, tm.direksi, http.MethodPost, "/api/tasks", body); code != http.StatusBadRequest {
		t.Errorf("task Direksi ke Staf: %d, mau 400", code)
	}
	var detail struct {
		Task struct {
			FromDireksi bool `json:"from_direksi"`
		} `json:"task"`
	}
	if code := tm.sendJSON(t, tm.manB, http.MethodGet, "/api/tasks/"+created.ID, "", &detail); code != http.StatusOK || !detail.Task.FromDireksi {
		t.Errorf("Manajer PIC membuka task Direksi: %d from_direksi %v", code, detail.Task.FromDireksi)
	}
	// Papan divisi Manajer PIC (yang dikirim UI sebagai bawaan) memuat task Direksi; papan Staf divisi yang sama tidak.
	board := fmt.Sprintf("/api/board?division=%d", tm.divB)
	if code, b := tm.rawSend(t, tm.manB, http.MethodGet, board, ""); code != http.StatusOK ||
		!strings.Contains(b, `"id":"`+created.ID+`"`) {
		t.Errorf("papan Creative Manajer PIC tanpa task Direksi: %d", code)
	}
	if code, b := tm.rawSend(t, tm.stafB, http.MethodGet, board, ""); code != http.StatusOK ||
		strings.Contains(b, `"id":"`+created.ID+`"`) {
		t.Errorf("papan Creative Staf memuat task Direksi: %d", code)
	}
	for name, c := range map[string]*http.Client{"Staf Creative": tm.stafB, "Manajer Marketing": tm.manA, "cocom": tm.cocom} {
		code := tm.call(t, c, http.MethodGet, "/api/tasks/"+created.ID, "")
		if name == "cocom" && code != http.StatusOK {
			t.Errorf("cocom melihat task Direksi: %d, mau 200 (melihat semua)", code)
		}
		if name != "cocom" && code == http.StatusOK {
			t.Errorf("%s melihat task Direksi", name)
		}
	}

	// Permintaan akses: Direksi tidak meminta; divisi Direksi tidak menerima permintaan.
	until := time.Now().Add(24 * time.Hour).Format(time.RFC3339)
	if code, _ := tm.ask(t, tm.direksi, tm.divB, `"task"`, until); code != http.StatusForbidden {
		t.Errorf("Direksi meminta akses: %d, mau 403", code)
	}
	var dir int64
	if err := tm.pool.QueryRow(ctx, `SELECT id FROM divisions WHERE is_direksi`).Scan(&dir); err != nil {
		t.Fatal(err)
	}
	if code, _ := tm.ask(t, tm.manA, dir, `"task"`, until); code != http.StatusBadRequest {
		t.Errorf("Manajer meminta akses ke divisi Direksi: %d, mau 400", code)
	}

	// Log audit Direksi tanpa kategori Aktivitas; Admin melihatnya.
	if _, err := tm.pool.Exec(ctx, `INSERT INTO audit_logs (user_id, action, entity, entity_id)
		VALUES ($1, 'activity_updated', 'activity', '1')`, tm.manAID); err != nil {
		t.Fatal(err)
	}
	hasActivity := func(c *http.Client) bool {
		t.Helper()
		var out struct {
			Entries []struct {
				Action string `json:"action"`
			} `json:"entries"`
		}
		if code := tm.sendJSON(t, c, http.MethodGet, "/api/audit-logs", "", &out); code != http.StatusOK {
			t.Fatalf("audit log: %d", code)
		}
		for _, e := range out.Entries {
			if e.Action == "activity_updated" {
				return true
			}
		}
		return false
	}
	if hasActivity(tm.direksi) {
		t.Error("Direksi melihat log Aktivitas")
	}
	if !hasActivity(tm.admin) {
		t.Error("Admin tidak melihat log Aktivitas")
	}
}
