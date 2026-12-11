package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"testing"

	"nvm-internal/internal/testdb"
)

// o3Team menambah divisi kedua ke taskTeam: Manajer dan Staf Creative, SPV divisi tim, Direksi, dan akun layanan.
type o3Team struct {
	taskTeam
	creative                    int64
	mgrKr, stafKr, spv, direksi *http.Client
	stafKrID, spvID, direksiID  int64
}

func newO3Team(t *testing.T) o3Team {
	t.Helper()
	tm := newTaskTeam(t)
	kr := testdb.Division(t, tm.pool, "Creative O3", true)
	testdb.User(t, tm.pool, "manajer.kr", "manager", kr, true)
	stafKrID := testdb.User(t, tm.pool, "staf.kr", "staff", kr, true)
	spvID := testdb.User(t, tm.pool, "spv.a", "spv", tm.division, true)
	direksiID := testdb.User(t, tm.pool, "direksi.a", "direksi", 0, true)
	return o3Team{
		taskTeam: tm, creative: kr,
		mgrKr:    tm.login(t, "manajer.kr", testdb.Password),
		stafKr:   tm.login(t, "staf.kr", testdb.Password),
		spv:      tm.login(t, "spv.a", testdb.Password),
		direksi:  tm.login(t, "direksi.a", testdb.Password),
		stafKrID: stafKrID, spvID: spvID, direksiID: direksiID,
	}
}

type o3Event struct {
	ID         int64 `json:"id"`
	DivisionID int64 `json:"division_id"`
	CanEdit    bool  `json:"can_edit"`
}

type o3Note struct {
	ID         int64 `json:"id"`
	DivisionID int64 `json:"division_id"`
	CanEdit    bool  `json:"can_edit"`
}

func (o o3Team) create(t *testing.T, c *http.Client, path, body string) (int, int64) {
	t.Helper()
	var out struct {
		ID   int64 `json:"id"`
		Note struct {
			ID int64 `json:"id"`
		} `json:"note"`
	}
	code := o.sendJSON(t, c, http.MethodPost, path, body, &out)
	if out.ID == 0 {
		out.ID = out.Note.ID
	}
	return code, out.ID
}

func (o o3Team) events(t *testing.T, c *http.Client, query string) (map[int64]o3Event, bool) {
	t.Helper()
	var out struct {
		Events   []o3Event `json:"events"`
		CanWrite bool      `json:"can_write"`
	}
	if code := o.sendJSON(t, c, http.MethodGet, "/api/timeline/events?month=2026-11"+query, "", &out); code != http.StatusOK {
		t.Fatalf("GET events %s: %d", query, code)
	}
	m := map[int64]o3Event{}
	for _, e := range out.Events {
		m[e.ID] = e
	}
	return m, out.CanWrite
}

// Revisi 63 O3: launching dan produksi di divisi pembuatnya, ditulis pemimpin divisi (Manajer dan SPV divisinya,
// Direksi, AI) dan Staf divisinya yang punya akses Timeline. Divisi lain hanya dibaca (403).
func TestO3TimelinePerDivisi(t *testing.T) {
	o := newO3Team(t)
	ev := `{"category":"launching","title":"Rilis","start_date":"2026-11-10"}`
	code, own := o.create(t, o.manager, "/api/timeline/events", ev)
	if code != http.StatusCreated {
		t.Fatalf("Manajer membuat event: %d", code)
	}
	code, kr := o.create(t, o.mgrKr, "/api/timeline/events", ev)
	if code != http.StatusCreated {
		t.Fatalf("Manajer Creative membuat event: %d", code)
	}

	// Manajer tidak mengubah atau menghapus event divisi lain, dan tidak membuat di divisi lain.
	put := fmt.Sprintf("/api/timeline/events/%d", kr)
	for _, w := range []struct{ method, path, body string }{
		{http.MethodPut, put, ev},
		{http.MethodDelete, put, ""},
		{http.MethodPost, "/api/timeline/events", fmt.Sprintf(`{"category":"produksi","title":"Syuting","start_date":"2026-11-11","division_id":%d}`, o.creative)},
	} {
		if code := o.sendJSON(t, o.manager, w.method, w.path, w.body, nil); code != http.StatusForbidden {
			t.Errorf("Manajer %s %s divisi lain: %d, mau 403", w.method, w.path, code)
		}
	}

	// Revisi 68: tanpa filter Manajer melihat divisinya saja; divisi lain butuh izin lihat (403 no_access).
	all, canWrite := o.events(t, o.manager, "")
	if _, seen := all[kr]; !canWrite || !all[own].CanEdit || seen || all[own].DivisionID != o.division {
		t.Errorf("Manajer tanpa filter: can_write %v, sendiri %+v, Creative terlihat %v", canWrite, all[own], seen)
	}
	if code := o.sendJSON(t, o.manager, http.MethodGet, fmt.Sprintf("/api/timeline/events?month=2026-11&division=%d", o.creative), "", nil); code != http.StatusForbidden {
		t.Errorf("Manajer melihat Creative tanpa izin: %d, mau 403", code)
	}

	// SPV menulis tanpa akses tersimpan (dari peran, seperti Manajer), hanya di divisinya.
	if code, _ := o.create(t, o.spv, "/api/timeline/events", ev); code != http.StatusCreated {
		t.Errorf("SPV membuat event: %d, mau 201", code)
	}
	if code := o.sendJSON(t, o.spv, http.MethodPut, fmt.Sprintf("/api/timeline/events/%d", own), ev, nil); code != http.StatusNoContent {
		t.Errorf("SPV mengubah event divisinya: %d, mau 204", code)
	}
	if code := o.sendJSON(t, o.spv, http.MethodDelete, put, "", nil); code != http.StatusForbidden {
		t.Errorf("SPV menghapus event Creative: %d, mau 403", code)
	}

	// Staf Creative dengan akses Timeline: divisinya saja.
	if _, err := o.pool.Exec(context.Background(), `UPDATE users SET can_manage_timeline = true WHERE id = $1`, o.stafKrID); err != nil {
		t.Fatal(err)
	}
	if code := o.sendJSON(t, o.stafKr, http.MethodPut, put, ev, nil); code != http.StatusNoContent {
		t.Errorf("Staf Creative berakses mengubah event Creative: %d, mau 204", code)
	}
	if code := o.sendJSON(t, o.stafKr, http.MethodDelete, fmt.Sprintf("/api/timeline/events/%d", own), "", nil); code != http.StatusForbidden {
		t.Errorf("Staf Creative menghapus event divisi lain: %d, mau 403", code)
	}

	// Direksi wajib memilih divisi, lalu menulis di divisi mana pun.
	if code, _ := o.create(t, o.direksi, "/api/timeline/events", ev); code != http.StatusBadRequest {
		t.Errorf("Direksi tanpa divisi: %d, mau 400", code)
	}
	code, dk := o.create(t, o.direksi, "/api/timeline/events", fmt.Sprintf(`{"category":"produksi","title":"Syuting","start_date":"2026-11-12","division_id":%d}`, o.creative))
	if code != http.StatusCreated {
		t.Fatalf("Direksi membuat event Creative: %d", code)
	}
	all, canWrite = o.events(t, o.direksi, "")
	if canWrite || !all[own].CanEdit || !all[dk].CanEdit || all[dk].DivisionID != o.creative {
		t.Errorf("Direksi semua divisi: can_write %v (mau false, harus pilih divisi), event %+v", canWrite, all[dk])
	}
	if _, canWrite := o.events(t, o.direksi, fmt.Sprintf("&division=%d", o.creative)); !canWrite {
		t.Error("Direksi melihat Creative: can_write harus true")
	}
	// Mengubah tidak memindah divisi kartu, walau division_id dikirim.
	if code := o.sendJSON(t, o.direksi, http.MethodPut, fmt.Sprintf("/api/timeline/events/%d", dk),
		fmt.Sprintf(`{"category":"produksi","title":"Syuting ulang","start_date":"2026-11-12","division_id":%d}`, o.division), nil); code != http.StatusNoContent {
		t.Fatalf("Direksi mengubah event: %d", code)
	}
	if all, _ = o.events(t, o.direksi, ""); all[dk].DivisionID != o.creative {
		t.Errorf("divisi kartu berubah saat diubah: %d", all[dk].DivisionID)
	}
}

// Revisi 63 O3: kehadiran disimpan di divisi orangnya saat ditulis, dan diisi oleh yang boleh menulis Timeline di
// divisi itu. Akun tanpa divisi tidak punya kehadiran.
func TestO3KehadiranDivisiOrangnya(t *testing.T) {
	o := newO3Team(t)
	absent := func(id int64) string {
		return fmt.Sprintf(`{"category":"kehadiran","start_date":"2026-11-12","user_id":%d,"absence_type":"sakit"}`, id)
	}
	if code, _ := o.create(t, o.manager, "/api/timeline/events", absent(o.stafKrID)); code != http.StatusForbidden {
		t.Errorf("Manajer mengisi kehadiran anggota Creative: %d, mau 403", code)
	}
	if code, _ := o.create(t, o.manager, "/api/timeline/events", absent(o.direksiID)); code != http.StatusBadRequest {
		t.Errorf("kehadiran akun tanpa divisi: %d, mau 400", code)
	}
	code, id := o.create(t, o.spv, "/api/timeline/events", absent(o.picID))
	if code != http.StatusCreated {
		t.Fatalf("SPV mengisi kehadiran anggotanya: %d", code)
	}
	code, kr := o.create(t, o.mgrKr, "/api/timeline/events", absent(o.stafKrID))
	if code != http.StatusCreated {
		t.Fatalf("Manajer Creative mengisi kehadiran anggotanya: %d", code)
	}
	all, _ := o.events(t, o.direksi, "")
	if all[id].DivisionID != o.division || all[kr].DivisionID != o.creative {
		t.Errorf("divisi kehadiran: %d dan %d, mau divisi orangnya", all[id].DivisionID, all[kr].DivisionID)
	}
	// Orangnya diganti ke anggota divisi lain: ditolak bagi yang tidak memimpin divisi itu.
	if code := o.sendJSON(t, o.manager, http.MethodPut, fmt.Sprintf("/api/timeline/events/%d", id), absent(o.stafKrID), nil); code != http.StatusForbidden {
		t.Errorf("Manajer memindah kehadiran ke anggota Creative: %d, mau 403", code)
	}
	// Orangnya pindah divisi: kartu lamanya tetap di divisi lama dan masih bisa diubah pemimpin divisi lama.
	if _, err := o.pool.Exec(context.Background(), `UPDATE users SET division_id = $1 WHERE id = $2`, o.creative, o.picID); err != nil {
		t.Fatal(err)
	}
	moved := fmt.Sprintf(`{"category":"kehadiran","start_date":"2026-11-12","user_id":%d,"absence_type":"izin_pribadi"}`, o.picID)
	if code := o.sendJSON(t, o.manager, http.MethodPut, fmt.Sprintf("/api/timeline/events/%d", id), moved, nil); code != http.StatusNoContent {
		t.Errorf("Manajer mengubah kehadiran orang yang sudah pindah: %d, mau 204", code)
	}
	if all, _ = o.events(t, o.direksi, ""); all[id].DivisionID != o.division {
		t.Errorf("kehadiran lama pindah divisi saat diubah: %d", all[id].DivisionID)
	}
	// Direksi dengan divisi pilihan yang tidak cocok dengan orangnya: 400.
	body := fmt.Sprintf(`{"category":"kehadiran","start_date":"2026-11-13","user_id":%d,"absence_type":"sakit","division_id":%d}`, o.stafKrID, o.division)
	if code, _ := o.create(t, o.direksi, "/api/timeline/events", body); code != http.StatusBadRequest {
		t.Errorf("Direksi memilih divisi yang bukan divisi orangnya: %d, mau 400", code)
	}
}

// Revisi 63 O3: Important Notes per divisi, termasuk urutan dan batas 50 catatan.
func TestO3NotesPerDivisi(t *testing.T) {
	o := newO3Team(t)
	note := func(c *http.Client, title string) int64 {
		t.Helper()
		code, id := o.create(t, c, "/api/timeline/notes", fmt.Sprintf(`{"title":%q}`, title))
		if code != http.StatusCreated {
			t.Fatalf("catatan %s: %d", title, code)
		}
		return id
	}
	a1, a2 := note(o.manager, "A1"), note(o.spv, "A2")
	k1 := note(o.mgrKr, "K1")

	list := func(c *http.Client, query string) ([]o3Note, bool, bool) {
		t.Helper()
		var out struct {
			Notes      []o3Note `json:"notes"`
			CanWrite   bool     `json:"can_write"`
			CanReorder bool     `json:"can_reorder"`
		}
		if code := o.sendJSON(t, c, http.MethodGet, "/api/timeline/notes"+query, "", &out); code != http.StatusOK {
			t.Fatalf("GET notes %s: %d", query, code)
		}
		return out.Notes, out.CanWrite, out.CanReorder
	}
	own := fmt.Sprintf("?division=%d", o.division)
	notes, canWrite, canReorder := list(o.manager, own)
	if len(notes) != 2 || !canWrite || !canReorder || !notes[0].CanEdit {
		t.Fatalf("Manajer divisinya: %+v can_write %v can_reorder %v", notes, canWrite, canReorder)
	}
	if notes, _, _ = list(o.manager, ""); len(notes) != 2 {
		t.Errorf("Manajer tanpa filter: %d catatan, mau 2 (divisinya saja, revisi 68)", len(notes))
	}
	if code := o.sendJSON(t, o.manager, http.MethodGet, fmt.Sprintf("/api/timeline/notes?division=%d", o.creative), "", nil); code != http.StatusForbidden {
		t.Errorf("Manajer melihat catatan Creative tanpa izin: %d, mau 403", code)
	}

	// Urutan hanya di satu divisi; catatan divisi lain di daftar ditolak.
	order := func(c *http.Client, body string) int {
		return o.sendJSON(t, c, http.MethodPut, "/api/timeline/notes/order", body, nil)
	}
	if code := order(o.manager, fmt.Sprintf(`{"ids":[%d,%d]}`, a2, a1)); code != http.StatusNoContent {
		t.Fatalf("urutkan divisi sendiri: %d", code)
	}
	if code := order(o.manager, fmt.Sprintf(`{"ids":[%d,%d,%d]}`, a1, a2, k1)); code != http.StatusBadRequest {
		t.Errorf("urutkan dengan catatan Creative: %d, mau 400", code)
	}
	if code := order(o.manager, fmt.Sprintf(`{"ids":[%d],"division_id":%d}`, k1, o.creative)); code != http.StatusForbidden {
		t.Errorf("urutkan divisi lain: %d, mau 403", code)
	}
	if code := order(o.direksi, fmt.Sprintf(`{"ids":[%d]}`, k1)); code != http.StatusBadRequest {
		t.Errorf("Direksi mengurutkan tanpa divisi: %d, mau 400", code)
	}
	if notes, _, _ = list(o.pic, own); notes[0].ID != a2 || notes[0].CanEdit {
		t.Errorf("urutan baru atau can_edit Staf tanpa akses: %+v", notes)
	}

	for _, w := range []struct {
		c      *http.Client
		method string
		path   string
	}{
		{o.manager, http.MethodPut, fmt.Sprintf("/api/timeline/notes/%d", k1)},
		{o.manager, http.MethodDelete, fmt.Sprintf("/api/timeline/notes/%d", k1)},
		{o.mgrKr, http.MethodDelete, fmt.Sprintf("/api/timeline/notes/%d", a1)},
	} {
		if code := o.sendJSON(t, w.c, w.method, w.path, `{"title":"Ganti"}`, nil); code != http.StatusForbidden {
			t.Errorf("%s %s divisi lain: %d, mau 403", w.method, w.path, code)
		}
	}

	// Batas 50 per divisi: Creative tetap bisa menambah walau divisi tim penuh.
	if _, err := o.pool.Exec(context.Background(), `INSERT INTO timeline_notes (title, position, division_id, created_by, updated_by)
		SELECT 'Isi ' || g, g + 10, $1, $2, $2 FROM generate_series(1, 48) g`, o.division, o.picID); err != nil {
		t.Fatal(err)
	}
	if code, _ := o.create(t, o.manager, "/api/timeline/notes", `{"title":"Ke-51"}`); code != http.StatusBadRequest {
		t.Errorf("catatan ke-51 divisi tim: %d, mau 400", code)
	}
	note(o.mgrKr, "K2")
	if code, _ := o.create(t, o.direksi, "/api/timeline/notes", `{"title":"Tanpa divisi"}`); code != http.StatusBadRequest {
		t.Errorf("Direksi tanpa divisi: %d, mau 400", code)
	}
}
