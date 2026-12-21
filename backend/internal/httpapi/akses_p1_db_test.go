package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"mime/multipart"
	"net/http"
	"testing"
	"time"

	"nvm-internal/internal/testdb"
)

// aksesTeam: dua divisi, A (Marketing, dari startServer) dan B (Creative). Pelaku uji ada di A atau tanpa divisi;
// data milik B dibuat Manajer B (revisi 68, docs/akses.md bagian 13 P1).
type aksesTeam struct {
	liveServer
	divB                                     int64
	stafA, spvA, manA, stafB, manB           *http.Client
	direksi, admin, cocom                    *http.Client
	stafAID, spvAID, manAID, stafBID, manBID int64
	direksiID, adminID, cocomID              int64
}

func newAksesTeam(t *testing.T) aksesTeam {
	t.Helper()
	s := startServer(t)
	tm := aksesTeam{liveServer: s}
	tm.divB = testdb.Division(t, s.pool, "Creative", true)
	tm.stafAID = testdb.User(t, s.pool, "staf.a", "staff", s.division, true)
	tm.spvAID = testdb.User(t, s.pool, "spv.a", "spv", s.division, true)
	tm.manAID = testdb.User(t, s.pool, "manajer.a", "manager", s.division, true)
	tm.stafBID = testdb.User(t, s.pool, "staf.b", "staff", tm.divB, true)
	tm.manBID = testdb.User(t, s.pool, "manajer.b", "manager", tm.divB, true)
	tm.direksiID = testdb.User(t, s.pool, "direksi.x", "direksi", 0, true)
	// Revisi 78: Direksi melihat divisi biasa hanya lewat daftar lihat; di sini A dan B masuk daftar.
	testdb.DireksiSees(t, s.pool, testdb.DireksiDivision(t, s.pool), s.division, tm.divB)
	tm.adminID = testdb.User(t, s.pool, "admin.x", "admin", 0, true)
	tm.cocomID = testdb.User(t, s.pool, "cocom", "manager", s.division, true)
	if _, err := s.pool.Exec(context.Background(),
		`UPDATE users SET is_service = true WHERE id = $1`, tm.cocomID); err != nil {
		t.Fatal(err)
	}
	tm.stafA = s.login(t, "staf.a", testdb.Password)
	tm.spvA = s.login(t, "spv.a", testdb.Password)
	tm.manA = s.login(t, "manajer.a", testdb.Password)
	tm.stafB = s.login(t, "staf.b", testdb.Password)
	tm.manB = s.login(t, "manajer.b", testdb.Password)
	tm.direksi = s.login(t, "direksi.x", testdb.Password)
	tm.admin = s.login(t, "admin.x", testdb.Password)
	tm.cocom = s.login(t, "cocom", testdb.Password)
	return tm
}

func (tm aksesTeam) grant(t *testing.T, user int64, kind string, division int64, until time.Time) int64 {
	t.Helper()
	var id int64
	if err := tm.pool.QueryRow(context.Background(), `
		INSERT INTO access_requests (requester_id, division_id, kind, requester_division_id, until, status, decided_by, decided_at)
		VALUES ($1, $2, $3, (SELECT division_id FROM users WHERE id = $1), $4, 'approved', $5, now()) RETURNING id`,
		user, division, kind, until, tm.manBID).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

func (tm aksesTeam) newTaskB(t *testing.T, title string) string {
	t.Helper()
	var out struct {
		ID string `json:"id"`
	}
	body := fmt.Sprintf(`{"title":%q,"urgency":"high","pic_ids":[%d]}`, title, tm.stafBID)
	if code := tm.sendJSON(t, tm.manB, http.MethodPost, "/api/tasks", body, &out); code != http.StatusCreated && code != http.StatusOK {
		t.Fatalf("buat task B: %d", code)
	}
	return out.ID
}

// boardHas: task id muncul di papan path.
func (tm aksesTeam) boardHas(t *testing.T, c *http.Client, path, id string) bool {
	t.Helper()
	var out struct {
		Columns []struct {
			Tasks []struct {
				ID string `json:"id"`
			} `json:"tasks"`
		} `json:"columns"`
	}
	if code := tm.sendJSON(t, c, http.MethodGet, path, "", &out); code != http.StatusOK {
		t.Fatalf("%s: %d", path, code)
	}
	for _, col := range out.Columns {
		for _, x := range col.Tasks {
			if x.ID == id {
				return true
			}
		}
	}
	return false
}

// errCode membaca kode galat dari jawaban non-2xx.
func (tm aksesTeam) errCode(t *testing.T, c *http.Client, path string) (int, string) {
	t.Helper()
	req, _ := http.NewRequest(http.MethodGet, tm.srv.URL+path, nil)
	res, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	var body struct {
		Error struct {
			Code string `json:"code"`
			Home string `json:"home"`
		} `json:"error"`
	}
	_ = json.NewDecoder(res.Body).Decode(&body)
	code := body.Error.Code
	if body.Error.Home != "" {
		code += ":home"
	}
	return res.StatusCode, code
}

func pngBytes(t *testing.T) []byte {
	t.Helper()
	var buf bytes.Buffer
	if err := png.Encode(&buf, image.NewRGBA(image.Rect(0, 0, 4, 4))); err != nil {
		t.Fatal(err)
	}
	return buf.Bytes()
}

func (tm aksesTeam) wbUpload(t *testing.T, c *http.Client, board string) string {
	t.Helper()
	var body bytes.Buffer
	mw := multipart.NewWriter(&body)
	fw, _ := mw.CreateFormFile("file", "logo.png")
	_, _ = fw.Write(pngBytes(t))
	_ = mw.Close()
	req, _ := http.NewRequest(http.MethodPost, tm.srv.URL+"/api/whiteboard/boards/"+board+"/files?x=0&y=0&w=240&h=160", &body)
	req.Header.Set("Origin", tm.srv.URL)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	res, err := c.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = res.Body.Close() }()
	var out struct {
		Card struct {
			File struct {
				ID string `json:"id"`
			} `json:"file"`
		} `json:"card"`
	}
	if res.StatusCode != http.StatusOK && res.StatusCode != http.StatusCreated {
		t.Fatalf("unggah berkas Whiteboard: %d", res.StatusCode)
	}
	if err := json.NewDecoder(res.Body).Decode(&out); err != nil || out.Card.File.ID == "" {
		t.Fatalf("id berkas tidak terbaca: %v", err)
	}
	return out.Card.File.ID
}

func TestAksesP1Task(t *testing.T) {
	tm := newAksesTeam(t)
	id := tm.newTaskB(t, "Video peluncuran")
	b := fmt.Sprint(tm.divB)

	// Manajer, SPV, dan Staf divisi A tidak melihat task B lewat jalur mana pun.
	for name, c := range map[string]*http.Client{"staf": tm.stafA, "spv": tm.spvA, "manajer": tm.manA} {
		if code := tm.call(t, c, http.MethodGet, "/api/tasks/"+id, ""); code != http.StatusNotFound {
			t.Errorf("%s detail: %d, mau 404", name, code)
		}
		if code := tm.call(t, c, http.MethodGet, "/api/tasks/"+id+"/attachments/x", ""); code != http.StatusNotFound {
			t.Errorf("%s lampiran: %d, mau 404", name, code)
		}
		if code := tm.call(t, c, http.MethodPost, "/api/tasks/"+id+"/move", `{"version":1,"to":"on_progress"}`); code != http.StatusNotFound {
			t.Errorf("%s pindah: %d, mau 404", name, code)
		}
		if st, code := tm.errCode(t, c, "/api/board?division="+b); st != http.StatusForbidden || code != CodeNoAccess {
			t.Errorf("%s papan B: %d %s, mau 403 no_access", name, st, code)
		}
		if st, code := tm.errCode(t, c, "/api/archive?division="+b); st != http.StatusForbidden || code != CodeNoAccess {
			t.Errorf("%s arsip B: %d %s, mau 403 no_access", name, st, code)
		}
		if tm.boardHas(t, c, "/api/board", id) {
			t.Errorf("%s: task B muncul di papan tanpa filter", name)
		}
		var list struct {
			Tasks []struct {
				ID string `json:"id"`
			} `json:"tasks"`
		}
		tm.sendJSON(t, c, http.MethodGet, "/api/tasks", "", &list)
		for _, x := range list.Tasks {
			if x.ID == id {
				t.Errorf("%s: task B muncul di /api/tasks", name)
			}
		}
	}

	// Direksi dan Admin melihat semua tanpa izin; akun layanan hanya divisinya (revisi 73 keputusan 9).
	if code := tm.call(t, tm.cocom, http.MethodGet, "/api/tasks/"+id, ""); code == http.StatusOK {
		t.Error("cocom membaca task B tanpa izin")
	}
	for name, c := range map[string]*http.Client{"direksi": tm.direksi, "admin": tm.admin} {
		if code := tm.call(t, c, http.MethodGet, "/api/tasks/"+id, ""); code != http.StatusOK {
			t.Errorf("%s detail: %d, mau 200", name, code)
		}
		if !tm.boardHas(t, c, "/api/board?division="+b, id) {
			t.Errorf("%s: task B tidak tampil di papan B", name)
		}
	}

	// Izin Task berlaku: papan dan detail terbuka. Izin Arsip saja tidak membuka task aktif. Izin habis menutup lagi.
	gid := tm.grant(t, tm.stafAID, "arsip", tm.divB, time.Now().Add(time.Hour))
	if code := tm.call(t, tm.stafA, http.MethodGet, "/api/tasks/"+id, ""); code != http.StatusNotFound {
		t.Errorf("izin Arsip membuka task aktif: %d", code)
	}
	if code := tm.call(t, tm.stafA, http.MethodGet, "/api/archive?division="+b, ""); code != http.StatusOK {
		t.Errorf("izin Arsip: arsip B %d, mau 200", code)
	}
	tm.grant(t, tm.stafAID, "task", tm.divB, time.Now().Add(time.Hour))
	if !tm.boardHas(t, tm.stafA, "/api/board?division="+b, id) {
		t.Error("izin Task: task B tidak tampil")
	}
	if code := tm.call(t, tm.stafA, http.MethodGet, "/api/tasks/"+id, ""); code != http.StatusOK {
		t.Errorf("izin Task: detail %d, mau 200", code)
	}
	// Hanya melihat: pindah tetap ditolak walau task terlihat.
	if code := tm.call(t, tm.stafA, http.MethodPost, "/api/tasks/"+id+"/move", `{"version":1,"to":"on_progress"}`); code != http.StatusForbidden {
		t.Errorf("izin Task: pindah %d, mau 403", code)
	}
	if _, err := tm.pool.Exec(context.Background(),
		`UPDATE access_requests SET until = now() - interval '1 second' WHERE requester_id = $1 AND kind = 'task'`, tm.stafAID); err != nil {
		t.Fatal(err)
	}
	if code := tm.call(t, tm.stafA, http.MethodGet, "/api/tasks/"+id, ""); code != http.StatusNotFound {
		t.Errorf("izin habis: detail %d, mau 404", code)
	}
	if _, err := tm.pool.Exec(context.Background(), `UPDATE access_requests SET status = 'revoked', ended_at = now(), ended_by = $2 WHERE id = $1`,
		gid, tm.manBID); err != nil {
		t.Fatal(err)
	}
	if st, _ := tm.errCode(t, tm.stafA, "/api/archive?division="+b); st != http.StatusForbidden {
		t.Errorf("izin dicabut: arsip %d, mau 403", st)
	}

	// Pembuat yang pindah divisi tetap melihat task buatannya (jawaban e12).
	if _, err := tm.pool.Exec(context.Background(), `UPDATE users SET division_id = $1 WHERE id = $2`, tm.liveServer.division, tm.manBID); err != nil {
		t.Fatal(err)
	}
	if code := tm.call(t, tm.manB, http.MethodGet, "/api/tasks/"+id, ""); code != http.StatusOK {
		t.Errorf("pembuat pindah divisi: %d, mau 200", code)
	}
}

func TestAksesP1AkunLayananHanyaLihat(t *testing.T) {
	tm := newAksesTeam(t)
	body := fmt.Sprintf(`{"title":"Rekap","urgency":"low","pic_ids":[%d],"division_id":%d}`, tm.stafBID, tm.divB)
	if code := tm.call(t, tm.cocom, http.MethodPost, "/api/tasks", body); code != http.StatusForbidden {
		t.Errorf("cocom buat task: %d, mau 403", code)
	}
	id := tm.newTaskB(t, "Desain feed")
	if code := tm.call(t, tm.cocom, http.MethodPost, "/api/tasks/"+id+"/move", `{"version":1,"to":"on_progress"}`); code != http.StatusForbidden {
		t.Errorf("cocom pindah task: %d, mau 403", code)
	}
	// Akun layanan tidak bisa menjadi PIC baru.
	body = fmt.Sprintf(`{"title":"Dengan AI","urgency":"low","pic_ids":[%d]}`, tm.cocomID)
	if code := tm.call(t, tm.manB, http.MethodPost, "/api/tasks", body); code != http.StatusBadRequest {
		t.Errorf("cocom sebagai PIC: %d, mau 400", code)
	}
	if code := tm.call(t, tm.cocom, http.MethodPost, "/api/labels", `{"name":"Rekap","color":"#123456"}`); code != http.StatusForbidden {
		t.Errorf("cocom buat label: %d, mau 403", code)
	}
	if code := tm.call(t, tm.cocom, http.MethodPost, "/api/divisions", `{"name":"Baru"}`); code != http.StatusForbidden {
		t.Errorf("cocom buat divisi: %d, mau 403", code)
	}
	if code := tm.call(t, tm.cocom, http.MethodPost, fmt.Sprintf("/api/users/%d/deactivate", tm.stafAID), ""); code != http.StatusForbidden {
		t.Errorf("cocom nonaktifkan akun: %d, mau 403", code)
	}
	if code := tm.call(t, tm.cocom, http.MethodPost, "/api/timeline/notes", fmt.Sprintf(`{"title":"x","body":"y","division_id":%d}`, tm.divB)); code != http.StatusForbidden {
		t.Errorf("cocom tulis Timeline: %d, mau 403", code)
	}
	if code := tm.call(t, tm.cocom, http.MethodPut, "/api/whiteboard/boards/root", `{"title":"x","version":1}`); code != http.StatusForbidden {
		t.Errorf("cocom ubah Whiteboard: %d, mau 403", code)
	}
	// Melihat tetap boleh: daftar pengguna, audit log divisinya, ekspor Aktivitas divisinya (revisi 73 keputusan 9).
	for _, p := range []string{"/api/users", "/api/audit-logs",
		fmt.Sprintf("/api/activities/export?from=2026-12-07&to=2026-12-11&division=%d", tm.division)} {
		if code := tm.call(t, tm.cocom, http.MethodGet, p, ""); code != http.StatusOK {
			t.Errorf("cocom %s: %d, mau 200", p, code)
		}
	}
}

func TestAksesP1AktivitasDanTimeline(t *testing.T) {
	tm := newAksesTeam(t)
	b := fmt.Sprint(tm.divB)
	for _, p := range []string{"/api/activities?date=2026-12-11&division=" + b, "/api/timeline/events?month=2026-12&division=" + b,
		"/api/timeline/notes?division=" + b} {
		if st, code := tm.errCode(t, tm.stafA, p); st != http.StatusForbidden || code != CodeNoAccess {
			t.Errorf("staf A %s: %d %s, mau 403 no_access", p, st, code)
		}
	}
	tm.grant(t, tm.manAID, "aktivitas", tm.divB, time.Now().Add(time.Hour))
	if code := tm.call(t, tm.manA, http.MethodGet, "/api/activities?date=2026-12-11&division="+b, ""); code != http.StatusOK {
		t.Errorf("izin Aktivitas: %d, mau 200", code)
	}
	// Izin lihat tidak memberi ekspor (jawaban f).
	if code := tm.call(t, tm.manA, http.MethodGet, "/api/activities/export?from=2026-12-07&to=2026-12-11&division="+b, ""); code != http.StatusForbidden {
		t.Errorf("ekspor dengan izin lihat: %d, mau 403", code)
	}
	if st, _ := tm.errCode(t, tm.manA, "/api/timeline/events?month=2026-12&division="+b); st != http.StatusForbidden {
		t.Errorf("izin Aktivitas membuka Timeline: %d", st)
	}
	tm.grant(t, tm.manAID, "timeline", tm.divB, time.Now().Add(time.Hour))
	if code := tm.call(t, tm.manA, http.MethodGet, "/api/timeline/events?month=2026-12&division="+b, ""); code != http.StatusOK {
		t.Errorf("izin Timeline: %d, mau 200", code)
	}
	// Tanpa filter, peran berdivisi hanya mendapat divisinya sendiri.
	var acts struct {
		People []struct {
			DivisionID *int64 `json:"division_id"`
		} `json:"people"`
	}
	tm.sendJSON(t, tm.stafB, http.MethodGet, "/api/activities?date=2026-12-11", "", &acts)
	for _, p := range acts.People {
		if p.DivisionID == nil || *p.DivisionID != tm.divB {
			t.Errorf("staf B tanpa filter melihat orang divisi lain: %v", p.DivisionID)
		}
	}
}

// homeOf: board_id divisi itu di pemilih "Papan divisi lain" (P5); "" bila belum boleh dilihat.
func (tm aksesTeam) homeOf(t *testing.T, c *http.Client, division int64) (string, bool) {
	t.Helper()
	var out struct {
		Homes []struct {
			DivisionID int64   `json:"division_id"`
			BoardID    *string `json:"board_id"`
		} `json:"homes"`
	}
	tm.sendJSON(t, c, http.MethodGet, "/api/whiteboard/homes", "", &out)
	for _, h := range out.Homes {
		if h.DivisionID == division {
			if h.BoardID == nil {
				return "", true
			}
			return *h.BoardID, true
		}
	}
	return "", false
}

func TestAksesP1Whiteboard(t *testing.T) {
	tm := newAksesTeam(t)
	// Admin membuka Hub lebih dulu, jadi papan divisi dibuat (revisi 73: Hub hanya Admin).
	if code := tm.call(t, tm.admin, http.MethodGet, "/api/whiteboard/boards/root", ""); code != http.StatusOK {
		t.Fatalf("admin Hub: %d", code)
	}
	var homeA, homeB string
	if err := tm.pool.QueryRow(context.Background(), `SELECT id::text FROM wb_boards WHERE is_division_home AND division_id = $1`,
		tm.liveServer.division).Scan(&homeA); err != nil {
		t.Fatal(err)
	}
	if err := tm.pool.QueryRow(context.Background(), `SELECT id::text FROM wb_boards WHERE is_division_home AND division_id = $1`,
		tm.divB).Scan(&homeB); err != nil {
		t.Fatal(err)
	}
	fileB := tm.wbUpload(t, tm.manB, homeB)
	if code := tm.call(t, tm.manB, http.MethodPut, "/api/whiteboard/boards/"+homeB, `{"title":"x","version":1}`); code == http.StatusOK {
		t.Error("judul papan divisi berubah")
	}

	// Hub: selain Admin dialihkan ke papan divisinya, termasuk akun layanan (revisi 73 keputusan 9).
	if st, code := tm.errCode(t, tm.stafA, "/api/whiteboard/boards/root"); st != http.StatusForbidden || code != CodeNoAccess+":home" {
		t.Errorf("staf A Hub: %d %s, mau 403 no_access dengan home", st, code)
	}
	if st, _ := tm.errCode(t, tm.cocom, "/api/whiteboard/boards/root"); st != http.StatusForbidden {
		t.Errorf("cocom Hub: %d, mau 403", st)
	}
	if code := tm.call(t, tm.cocom, http.MethodGet, "/api/whiteboard/files/"+fileB, ""); code == http.StatusOK {
		t.Error("cocom membuka berkas papan B")
	}
	for name, c := range map[string]*http.Client{"admin": tm.admin} {
		if code := tm.call(t, c, http.MethodGet, "/api/whiteboard/boards/root", ""); code != http.StatusOK {
			t.Errorf("%s Hub: %d, mau 200", name, code)
		}
		if code := tm.call(t, c, http.MethodGet, "/api/whiteboard/files/"+fileB, ""); code != http.StatusOK {
			t.Errorf("%s berkas B: %d, mau 200", name, code)
		}
	}
	// Breadcrumb papan divisi tidak memuat Hub.
	var board struct {
		Board struct {
			Crumbs []struct {
				ID string `json:"id"`
			} `json:"crumbs"`
		} `json:"board"`
	}
	tm.sendJSON(t, tm.stafA, http.MethodGet, "/api/whiteboard/boards/"+homeA, "", &board)
	if cr := board.Board.Crumbs; len(cr) != 1 || cr[0].ID != homeA {
		t.Errorf("breadcrumb staf A: %+v, mau hanya papan divisinya", cr)
	}

	// Papan, berkas (temuan L4), pencarian, dan daftar papan B tertutup untuk A.
	if st, code := tm.errCode(t, tm.stafA, "/api/whiteboard/boards/"+homeB); st != http.StatusForbidden || code != CodeNoAccess {
		t.Errorf("staf A papan B: %d %s", st, code)
	}
	for _, p := range []string{"/api/whiteboard/files/" + fileB, "/api/whiteboard/files/" + fileB + "?thumb=1"} {
		if code := tm.call(t, tm.stafA, http.MethodGet, p, ""); code != http.StatusNotFound {
			t.Errorf("staf A %s: %d, mau 404", p, code)
		}
	}
	var search struct {
		Results []json.RawMessage `json:"results"`
		Cards   []json.RawMessage `json:"cards"`
	}
	tm.sendJSON(t, tm.stafA, http.MethodGet, "/api/whiteboard/search?q=Creative", "", &search)
	if len(search.Results)+len(search.Cards) != 0 {
		t.Errorf("pencarian membuka papan B: %d hasil", len(search.Results)+len(search.Cards))
	}
	var opts struct {
		Boards []struct {
			ID       string  `json:"id"`
			ParentID *string `json:"parent_id"`
		} `json:"boards"`
	}
	tm.sendJSON(t, tm.stafA, http.MethodGet, "/api/whiteboard/boards", "", &opts)
	seen := map[string]bool{}
	for _, o := range opts.Boards {
		seen[o.ID] = true
	}
	for _, o := range opts.Boards {
		if o.ID == homeB {
			t.Error("daftar Pindahkan ke papan memuat papan B")
		}
		// Induk yang tidak terlihat (Hub) harus null, kalau tidak pohon dialog Pindahkan kosong.
		if o.ParentID != nil && !seen[*o.ParentID] {
			t.Errorf("papan %s menunjuk induk tak terlihat %s", o.ID, *o.ParentID)
		}
		if o.ID == homeA && o.ParentID != nil {
			t.Errorf("papan divisi A harus akar pohon, induk %s", *o.ParentID)
		}
	}

	// Pemilih papan divisi lain: papan sendiri terbuka, papan B tanpa id sampai ada izin.
	if id, ok := tm.homeOf(t, tm.stafA, tm.liveServer.division); !ok || id != homeA {
		t.Errorf("homes staf A divisinya: %q %v, mau %s", id, ok, homeA)
	}
	if id, ok := tm.homeOf(t, tm.stafA, tm.divB); !ok || id != "" {
		t.Errorf("homes staf A divisi B tanpa izin: %q %v, mau tanpa id", id, ok)
	}

	// Izin Whiteboard membuka papan dan berkasnya, hanya lihat.
	tm.grant(t, tm.stafAID, "whiteboard", tm.divB, time.Now().Add(time.Hour))
	if id, _ := tm.homeOf(t, tm.stafA, tm.divB); id != homeB {
		t.Errorf("homes staf A divisi B dengan izin: %q, mau %s", id, homeB)
	}
	if code := tm.call(t, tm.stafA, http.MethodGet, "/api/whiteboard/boards/"+homeB, ""); code != http.StatusOK {
		t.Errorf("izin Whiteboard: papan B %d", code)
	}
	if code := tm.call(t, tm.stafA, http.MethodGet, "/api/whiteboard/files/"+fileB, ""); code != http.StatusOK {
		t.Errorf("izin Whiteboard: berkas B %d", code)
	}
	if code := tm.call(t, tm.stafA, http.MethodPost, "/api/whiteboard/boards/"+homeB+"/cards",
		`{"kind":"note","x":0,"y":0,"w":200,"h":120,"content":{}}`); code != http.StatusForbidden {
		t.Errorf("izin Whiteboard: tulis kartu %d, mau 403", code)
	}
}

// wbHome: papan divisi pelaku, dari pengalihan Hub (403 no_access dengan home). Sejak revisi 68 Hub hanya untuk
// Direksi, jadi uji Staf dan Manajer menulis di papan divisinya. Membuka Hub juga membuat papan divisi yang belum ada.
func (s liveServer) wbHome(t *testing.T, c *http.Client) string {
	t.Helper()
	code, body := s.rawSend(t, c, http.MethodGet, "/api/whiteboard/boards/root", "")
	var out struct {
		Error struct {
			Home string `json:"home"`
		} `json:"error"`
	}
	if err := json.Unmarshal([]byte(body), &out); code != http.StatusForbidden || err != nil || out.Error.Home == "" {
		t.Fatalf("papan divisi: %d %s", code, body)
	}
	return out.Error.Home
}

// Pemilih "Papan divisi lain" hanya menawarkan papan yang terlihat atau yang izin Whiteboard-nya bisa diminta peran itu.
func TestHomesHanyaYangBisaDiminta(t *testing.T) {
	tm := newAksesTeam(t)
	dir := testdb.DireksiDivision(t, tm.pool)
	peer := testdb.NewDireksiDivision(t, tm.pool, "Direksi Kedua")
	if code := tm.call(t, tm.admin, http.MethodGet, "/api/whiteboard/boards/root", ""); code != http.StatusOK {
		t.Fatalf("admin Hub: %d", code)
	}
	cases := []struct {
		who      string
		c        *http.Client
		division int64
		listed   bool
		board    bool
	}{
		{"staf divisi direksi", tm.stafA, dir, false, false},
		{"staf divisi direksi kedua", tm.stafA, peer, false, false},
		{"staf divisi biasa lain", tm.stafA, tm.divB, true, false},
		{"cocom divisi direksi", tm.cocom, dir, false, false},
		{"cocom divisi biasa lain", tm.cocom, tm.divB, true, false},
		{"direksi papan sendiri", tm.direksi, dir, true, true},
		{"direksi divisi direksi lain", tm.direksi, peer, true, true},
		{"direksi divisi biasa di daftar", tm.direksi, tm.divB, false, false},
	}
	for _, c := range cases {
		board, listed := tm.homeOf(t, c.c, c.division)
		if listed != c.listed || (board != "") != c.board {
			t.Errorf("%s: tampil %v papan %q, ingin tampil %v papan %v", c.who, listed, board, c.listed, c.board)
		}
	}
}
