package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"nvm-internal/internal/testdb"
)

// Revisi 78, audit akses lewat API (docs/direksi.md bagian R78-4): Sekretaris di divisi direksi pertama dan Direksi
// di divisi direksi kedua yang daftar lihatnya kosong mencoba menembus API, berkas, ekspor, Timeline, WS, dan
// pengaturan daftar lihat. Divisi direksi pertama melihat A dan B (newAksesTeam).
func TestAksesR78(t *testing.T) {
	tm := newAksesTeam(t)
	ctx := context.Background()
	dir1 := testdb.DireksiDivision(t, tm.pool)
	testdb.User(t, tm.pool, "sek.x", "sekretaris", dir1, true)
	sek := tm.login(t, "sek.x", testdb.Password)
	dir2 := testdb.NewDireksiDivision(t, tm.pool, "Direksi Dua")
	testdb.User(t, tm.pool, "direksi.dua", "direksi", dir2, true)
	boss2 := tm.login(t, "direksi.dua", testdb.Password)
	taskB := tm.newTaskB(t, "Brief B")
	month := officeDate(0)[:7]

	if !tm.boardHas(t, sek, fmt.Sprintf("/api/board?division=%d", tm.divB), taskB) {
		t.Error("Sekretaris tidak melihat task divisi di daftar lihat")
	}

	// Direksi divisi kedua tanpa daftar lihat: divisi biasa tertutup di semua jalur baca.
	for _, path := range []string{
		fmt.Sprintf("/api/board?division=%d", tm.divB),
		fmt.Sprintf("/api/archive?division=%d", tm.divB),
		fmt.Sprintf("/api/timeline/events?month=%s&division=%d", month, tm.divB),
		"/api/tasks/" + taskB,
		"/api/tasks/" + taskB + "/attachments/1",
		"/api/activities?date=" + officeDate(0),
		"/api/activities/export?from=2026-12-07&to=2026-12-11",
	} {
		if code := tm.call(t, boss2, http.MethodGet, path, ""); code != http.StatusForbidden && code != http.StatusNotFound {
			t.Errorf("Direksi divisi kedua %s: %d, mau 403 atau 404", path, code)
		}
	}
	if _, body := tm.rawSend(t, boss2, http.MethodGet, "/api/tasks?q=Brief", ""); strings.Contains(body, taskB) {
		t.Error("pencarian task membuka task divisi di luar daftar lihat")
	}
	if _, body := tm.rawSend(t, boss2, http.MethodGet, "/api/archive", ""); strings.Contains(body, taskB) {
		t.Error("Arsip tanpa filter membuka divisi di luar daftar lihat")
	}

	// Poin 5: divisi direksi saling melihat Task dan Whiteboard, hanya lihat.
	if code := tm.call(t, boss2, http.MethodGet, fmt.Sprintf("/api/board?division=%d", dir1), ""); code != http.StatusOK {
		t.Errorf("Direksi kedua melihat papan Task divisi direksi pertama: %d", code)
	}
	home1 := tm.wbHome(t, tm.direksi)
	file := tm.wbUpload(t, tm.direksi, home1)
	if code := tm.call(t, boss2, http.MethodGet, "/api/whiteboard/boards/"+home1, ""); code != http.StatusOK {
		t.Errorf("Direksi kedua membuka Whiteboard divisi direksi pertama: %d", code)
	}
	if code := tm.call(t, boss2, http.MethodPost, "/api/whiteboard/boards/"+home1+"/cards", `{"kind":"note","x":0,"y":0,"w":240,"h":160}`); code < 400 {
		t.Errorf("Direksi kedua menulis di Whiteboard divisi direksi pertama: %d", code)
	}
	if code := tm.call(t, boss2, http.MethodGet, "/api/whiteboard/files/"+file, ""); code != http.StatusOK {
		t.Errorf("Direksi kedua membuka berkas Whiteboard divisi direksi pertama: %d", code)
	}
	if code := tm.call(t, tm.manA, http.MethodGet, "/api/whiteboard/files/"+file, ""); code != http.StatusForbidden && code != http.StatusNotFound {
		t.Errorf("Manajer A membuka berkas Whiteboard divisi direksi: %d", code)
	}

	// Poin 3: daftar lihat diatur Admin dan Direksi divisi itu; Sekretaris dan Direksi divisi lain tidak.
	views := func(c *http.Client, dir int64, ids string) int {
		return tm.call(t, c, http.MethodPut, fmt.Sprintf("/api/direksi-divisions/%d/views", dir), `{"division_ids":[`+ids+`]}`)
	}
	if code := views(sek, dir1, fmt.Sprint(tm.divB)); code != http.StatusForbidden {
		t.Errorf("Sekretaris mengatur daftar lihat: %d, mau 403", code)
	}
	if code := views(tm.direksi, dir2, fmt.Sprint(tm.divB)); code != http.StatusForbidden {
		t.Errorf("Direksi mengatur daftar lihat divisi direksi lain: %d, mau 403", code)
	}
	if code := views(tm.manA, dir2, fmt.Sprint(tm.divB)); code != http.StatusForbidden {
		t.Errorf("Manajer mengatur daftar lihat: %d, mau 403", code)
	}
	if code := views(tm.admin, dir2, fmt.Sprint(dir1)); code != http.StatusBadRequest {
		t.Errorf("divisi direksi di daftar lihat: %d, mau 400", code)
	}

	// WS: event task B tidak sampai sebelum daftar diatur; sesudahnya sampai tanpa menyambung ulang.
	conn, _, err := tm.dialTasks(t, boss2, tm.srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	ch := events(t, conn)
	time.Sleep(100 * time.Millisecond)
	nextOf := func(wait time.Duration) map[string]any {
		deadline := time.Now().Add(wait)
		for {
			left := time.Until(deadline)
			if left <= 0 {
				return nil
			}
			if m := nextEvent(ch, left); m == nil || m["t"] != "notif" {
				return m
			}
		}
	}
	version := 1
	edit := func() {
		t.Helper()
		body := fmt.Sprintf(`{"version":%d,"title":"Brief B %d","urgency":"high","pic_ids":[%d]}`, version, version, tm.stafBID)
		if code := tm.call(t, tm.manB, http.MethodPut, "/api/tasks/"+taskB, body); code != http.StatusOK && code != http.StatusNoContent {
			t.Fatalf("ubah task B: %d", code)
		}
		version++
	}
	edit()
	if m := nextOf(400 * time.Millisecond); m != nil {
		t.Errorf("WS Direksi kedua menerima event divisi di luar daftar: %v", m)
	}
	if code := views(tm.admin, dir2, fmt.Sprint(tm.divB)); code != http.StatusOK {
		t.Fatalf("Admin mengatur daftar lihat: %d", code)
	}
	if m := nextOf(3 * time.Second); m == nil || m["t"] != "access_changed" {
		t.Errorf("daftar lihat berubah: mau access_changed, dapat %v", m)
	}
	edit()
	if m := nextOf(3 * time.Second); m == nil || m["t"] != "task" || m["task_id"] != taskB {
		t.Errorf("WS Direksi kedua sesudah daftar diatur: %v", m)
	}
	if !tm.boardHas(t, boss2, fmt.Sprintf("/api/board?division=%d", tm.divB), taskB) {
		t.Error("Direksi kedua tidak melihat task B sesudah daftar diatur")
	}

	// Poin 2: divisi direksi baru dibuat Admin dan Direksi; Sekretaris dan Manajer tidak.
	for name, c := range map[string]*http.Client{"Sekretaris": sek, "Manajer": tm.manA} {
		if code := tm.call(t, c, http.MethodPost, "/api/direksi-divisions", `{"name":"Direksi Tiga"}`); code != http.StatusForbidden {
			t.Errorf("%s membuat divisi direksi: %d, mau 403", name, code)
		}
	}
	if code := tm.call(t, tm.direksi, http.MethodPost, "/api/direksi-divisions", `{"name":"Direksi Tiga"}`); code != http.StatusCreated {
		t.Errorf("Direksi membuat divisi direksi: %d, mau 201", code)
	}
	for action, want := range map[string]int{"direksi_division_created": 1, "direksi_views_changed": 1} {
		var n int
		if err := tm.pool.QueryRow(ctx, `SELECT count(*) FROM audit_logs WHERE action = $1`, action).Scan(&n); err != nil || n != want {
			t.Errorf("audit %s: %d %v, mau %d", action, n, err, want)
		}
	}

	// Poin 6: Sekretaris mengelola Manajer, tetapi tidak Direksi.
	if code := tm.call(t, sek, http.MethodPost, fmt.Sprintf("/api/users/%d/deactivate", tm.direksiID), ""); code != http.StatusForbidden {
		t.Errorf("Sekretaris menonaktifkan Direksi: %d, mau 403", code)
	}
	if code := tm.call(t, sek, http.MethodPost, fmt.Sprintf("/api/users/%d/deactivate", tm.manAID), ""); code != http.StatusNoContent && code != http.StatusOK {
		t.Errorf("Sekretaris menonaktifkan Manajer: %d", code)
	}
	tm.call(t, sek, http.MethodPost, fmt.Sprintf("/api/users/%d/activate", tm.manAID), "")
	body := fmt.Sprintf(`{"name":"Sek Baru","username":"sek.baru","role":"sekretaris","division_id":%d,"password":"sementara1"}`, dir1)
	if code := tm.call(t, sek, http.MethodPost, "/api/users", body); code < 400 {
		t.Errorf("Sekretaris membuat Sekretaris: %d", code)
	}

	// Poin 7: PIC task Direksi hanya Manajer dari daftar lihat, label "Dari <nama> (<peran>)".
	create := func(c *http.Client, pic int64) (int, string) {
		var out struct {
			ID string `json:"id"`
		}
		code := tm.sendJSON(t, c, http.MethodPost, "/api/tasks", fmt.Sprintf(`{"title":"Arahan","urgency":"high","pic_ids":[%d]}`, pic), &out)
		return code, out.ID
	}
	if code, _ := create(boss2, tm.manAID); code != http.StatusBadRequest {
		t.Errorf("Direksi kedua memberi task ke Manajer A di luar daftar: %d, mau 400", code)
	}
	for _, c := range []struct {
		name  string
		c     *http.Client
		label string
	}{
		{"Direksi kedua", boss2, "Dari direksi.dua (Direksi)"},
		{"Sekretaris", sek, "Dari sek.x (Sekretaris)"},
	} {
		code, id := create(c.c, tm.manBID)
		if code != http.StatusCreated && code != http.StatusOK {
			t.Errorf("%s memberi task ke Manajer B: %d", c.name, code)
			continue
		}
		if _, body := tm.rawSend(t, tm.manB, http.MethodGet, "/api/tasks/"+id, ""); !strings.Contains(body, `"from_label":"`+c.label+`"`) {
			t.Errorf("%s: label kartu tidak %q", c.name, c.label)
		}
	}

	// Poin 8: Seluruh divisi dari divisi direksi kedua hanya ke divisi di daftarnya (B), bukan A.
	var ev struct {
		ID int64 `json:"id"`
	}
	start := officeDate(0)
	if code := tm.sendJSON(t, boss2, http.MethodPost, "/api/timeline/events",
		`{"category":"launching","title":"Arahan umum","start_date":"`+start+`","scope":"semua"}`, &ev); code != http.StatusCreated {
		t.Fatalf("Direksi kedua membuat jadwal seluruh divisi: %d", code)
	}
	has := func(c *http.Client) bool {
		_, body := tm.rawSend(t, c, http.MethodGet, "/api/timeline/events?month="+month, "")
		return strings.Contains(body, fmt.Sprintf(`"id":%d,`, ev.ID))
	}
	if !has(tm.stafB) || has(tm.stafA) {
		t.Errorf("jadwal seluruh divisi: B %v, A %v; mau B saja", has(tm.stafB), has(tm.stafA))
	}
}
