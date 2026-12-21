package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"

	"nvm-internal/internal/akses"
	"nvm-internal/internal/testdb"
)

// Revisi 68 P2: permintaan izin lihat (docs/akses.md bagian 5 dan 6).

func officeDate(days int) string {
	wib := time.FixedZone("WIB", 7*3600)
	return time.Now().In(wib).AddDate(0, 0, days).Format("2006-01-02")
}

type aksesNotif struct {
	Kind   string `json:"kind"`
	Access *struct {
		ID        int64  `json:"id"`
		Kind      string `json:"kind"`
		Status    string `json:"status"`
		CanDecide bool   `json:"can_decide"`
	} `json:"access"`
}

func (tm aksesTeam) notifs(t *testing.T, c *http.Client) []aksesNotif {
	t.Helper()
	var out struct {
		Items []aksesNotif `json:"items"`
	}
	if code := tm.sendJSON(t, c, http.MethodGet, "/api/notifications", "", &out); code != http.StatusOK {
		t.Fatalf("notifikasi: %d", code)
	}
	return out.Items
}

func (tm aksesTeam) ask(t *testing.T, c *http.Client, division int64, kinds, until string) (int, []int64) {
	t.Helper()
	var out struct {
		IDs []int64 `json:"ids"`
	}
	body := fmt.Sprintf(`{"division_id":%d,"kinds":[%s],"until":%q,"note":"Untuk rekap kampanye"}`, division, kinds, until)
	code := tm.sendJSON(t, c, http.MethodPost, "/api/akses/requests", body, &out)
	return code, out.IDs
}

func TestAksesP2AlurPenuh(t *testing.T) {
	tm := newAksesTeam(t)
	id := tm.newTaskB(t, "Brief Creative")
	boardB := fmt.Sprintf("/api/board?division=%d", tm.divB)
	if st, code := tm.errCode(t, tm.stafA, boardB); st != http.StatusForbidden || code != CodeNoAccess {
		t.Fatalf("sebelum izin: %d %s", st, code)
	}

	code, ids := tm.ask(t, tm.stafA, tm.divB, `"task","arsip"`, officeDate(3))
	if code != http.StatusCreated || len(ids) != 2 {
		t.Fatalf("minta akses: %d %v", code, ids)
	}
	if code, _ := tm.ask(t, tm.stafA, tm.divB, `"task"`, officeDate(3)); code != http.StatusBadRequest {
		t.Errorf("permintaan ganda: %d, mau 400", code)
	}

	// Manajer B mendapat notifikasi dengan tombol putus; Manajer A tidak.
	got := 0
	for _, n := range tm.notifs(t, tm.manB) {
		if n.Kind == "access_request" && n.Access != nil && n.Access.CanDecide {
			got++
		}
	}
	if got != 2 {
		t.Errorf("notifikasi Manajer B yang bisa diputus: %d, mau 2", got)
	}
	for _, n := range tm.notifs(t, tm.manA) {
		if n.Kind == "access_request" {
			t.Error("Manajer A ikut menerima permintaan ke divisi B")
		}
	}

	approve := fmt.Sprintf("/api/akses/requests/%d/approve", ids[0])
	for name, c := range map[string]*http.Client{"Manajer A": tm.manA, "Staf B": tm.stafB, "cocom": tm.cocom, "peminta": tm.stafA} {
		if code := tm.call(t, c, http.MethodPost, approve, ""); code != http.StatusForbidden {
			t.Errorf("%s menyetujui: %d, mau 403", name, code)
		}
	}
	if code := tm.call(t, tm.manB, http.MethodPost, fmt.Sprintf("/api/akses/requests/%d/reject", ids[1]), `{"note":""}`); code != http.StatusBadRequest {
		t.Errorf("tolak tanpa alasan: %d, mau 400", code)
	}
	if code := tm.call(t, tm.manB, http.MethodPost, fmt.Sprintf("/api/akses/requests/%d/reject", ids[1]), `{"note":"Arsip belum rapi"}`); code != http.StatusNoContent {
		t.Fatalf("tolak arsip: %d", code)
	}
	if code := tm.call(t, tm.manB, http.MethodPost, approve, ""); code != http.StatusNoContent {
		t.Fatalf("Manajer B menyetujui: %d", code)
	}
	if code := tm.call(t, tm.manB, http.MethodPost, approve, ""); code != http.StatusBadRequest {
		t.Errorf("menyetujui dua kali: %d, mau 400", code)
	}

	if !tm.boardHas(t, tm.stafA, boardB, id) {
		t.Fatal("izin disetujui tetapi task B tidak terlihat")
	}
	if code := tm.call(t, tm.stafA, http.MethodGet, "/api/tasks/"+id, ""); code != http.StatusOK {
		t.Errorf("detail task B dengan izin: %d", code)
	}
	if st, code := tm.errCode(t, tm.stafA, fmt.Sprintf("/api/archive?division=%d", tm.divB)); st != http.StatusForbidden || code != CodeNoAccess {
		t.Errorf("Arsip yang ditolak: %d %s", st, code)
	}
	// Izin hanya lihat: memindah task B tetap ditolak.
	if code, _ := tm.rawSend(t, tm.stafA, http.MethodPost, "/api/tasks/"+id+"/move", `{"to":"on_progress","version":1}`); code == http.StatusOK {
		t.Error("izin lihat dipakai untuk memindah task")
	}
	var me struct {
		User struct {
			Grants []struct {
				Kind     string `json:"kind"`
				Division int64  `json:"division_id"`
			} `json:"grants"`
			CanAskAccess bool `json:"can_ask_access"`
		} `json:"user"`
	}
	tm.sendJSON(t, tm.stafA, http.MethodGet, "/api/auth/me", "", &me)
	if len(me.User.Grants) != 1 || me.User.Grants[0].Kind != "task" || me.User.Grants[0].Division != tm.divB || !me.User.CanAskAccess {
		t.Errorf("izin di /auth/me: %+v", me.User)
	}

	var page struct {
		Mine     []struct{ State string } `json:"mine"`
		Incoming []struct {
			State     string `json:"state"`
			CanRevoke bool   `json:"can_revoke"`
		} `json:"incoming"`
	}
	tm.sendJSON(t, tm.manB, http.MethodGet, "/api/akses", "", &page)
	revocable := 0
	for _, r := range page.Incoming {
		if r.CanRevoke {
			revocable++
		}
	}
	if len(page.Incoming) != 2 || revocable != 1 {
		t.Errorf("halaman Akses Manajer B: %+v", page.Incoming)
	}

	// Cabut: seketika tertutup lagi, peminta diberi tahu.
	if code := tm.call(t, tm.manA, http.MethodPost, fmt.Sprintf("/api/akses/requests/%d/revoke", ids[0]), ""); code != http.StatusForbidden {
		t.Errorf("Manajer A mencabut: %d, mau 403", code)
	}
	if code := tm.call(t, tm.manB, http.MethodPost, fmt.Sprintf("/api/akses/requests/%d/revoke", ids[0]), ""); code != http.StatusNoContent {
		t.Fatalf("cabut: %d", code)
	}
	if st, _ := tm.errCode(t, tm.stafA, boardB); st != http.StatusForbidden {
		t.Errorf("sesudah dicabut: %d, mau 403", st)
	}
	if code := tm.call(t, tm.stafA, http.MethodGet, "/api/tasks/"+id, ""); code != http.StatusNotFound {
		t.Errorf("detail task B sesudah dicabut: %d, mau 404", code)
	}
	kinds := map[string]int{}
	for _, n := range tm.notifs(t, tm.stafA) {
		kinds[n.Kind]++
	}
	if kinds["access_approved"] != 1 || kinds["access_rejected"] != 1 || kinds["access_revoked"] != 1 {
		t.Errorf("notifikasi peminta: %v", kinds)
	}

	var audits int
	if err := tm.pool.QueryRow(context.Background(), `SELECT count(*) FROM audit_logs WHERE entity = 'access'`).Scan(&audits); err != nil || audits != 5 {
		t.Errorf("audit akses: %d %v, mau 5 (2 minta, tolak, setujui, cabut)", audits, err)
	}
	// Sesudah dicabut boleh meminta lagi.
	if code, _ := tm.ask(t, tm.stafA, tm.divB, `"task"`, officeDate(1)); code != http.StatusCreated {
		t.Errorf("minta lagi sesudah dicabut: %d", code)
	}
}

func TestAksesP2Pagar(t *testing.T) {
	tm := newAksesTeam(t)
	for _, tc := range []struct {
		name  string
		c     *http.Client
		div   int64
		kinds string
		until string
		want  int
	}{
		{"lewat 90 hari", tm.stafA, tm.divB, `"task"`, officeDate(91), http.StatusBadRequest},
		{"tanggal lewat", tm.stafA, tm.divB, `"task"`, officeDate(-1), http.StatusBadRequest},
		{"jenis tidak dikenal", tm.stafA, tm.divB, `"rahasia"`, officeDate(1), http.StatusBadRequest},
		{"tanpa jenis", tm.stafA, tm.divB, ``, officeDate(1), http.StatusBadRequest},
		{"divisi sendiri", tm.stafA, tm.liveServer.division, `"task"`, officeDate(1), http.StatusBadRequest},
		{"Direksi ke divisi di daftar lihat", tm.direksi, tm.divB, `"task"`, officeDate(1), http.StatusBadRequest},
		{"Admin", tm.admin, tm.divB, `"task"`, officeDate(1), http.StatusForbidden},
		{"cocom", tm.cocom, tm.divB, `"task"`, officeDate(1), http.StatusCreated}, // revisi 73 keputusan 9
		{"90 hari pas", tm.spvA, tm.divB, `"timeline"`, officeDate(90), http.StatusCreated},
	} {
		if code, _ := tm.ask(t, tc.c, tc.div, tc.kinds, tc.until); code != tc.want {
			t.Errorf("%s: %d, mau %d", tc.name, code, tc.want)
		}
	}

	// Revisi 78 e4: divisi biasa di luar daftar lihat diminta seperti peran biasa, hanya Task, Arsip, dan Timeline.
	if _, err := tm.pool.Exec(context.Background(), `DELETE FROM direksi_views WHERE division_id = $1`, tm.divB); err != nil {
		t.Fatal(err)
	}
	if code, _ := tm.ask(t, tm.direksi, tm.divB, `"aktivitas"`, officeDate(1)); code != http.StatusBadRequest {
		t.Errorf("Direksi meminta Aktivitas: %d, mau 400", code)
	}
	if code, _ := tm.ask(t, tm.direksi, tm.divB, `"task"`, officeDate(1)); code != http.StatusCreated {
		t.Errorf("Direksi meminta Task di luar daftar: %d, mau 201", code)
	}

	// Batal hanya oleh peminta; orang lain mendapat 404.
	_, ids := tm.ask(t, tm.manA, tm.divB, `"aktivitas"`, officeDate(2))
	cancel := fmt.Sprintf("/api/akses/requests/%d/cancel", ids[0])
	if code := tm.call(t, tm.stafA, http.MethodPost, cancel, ""); code != http.StatusNotFound {
		t.Errorf("orang lain membatalkan: %d, mau 404", code)
	}
	if code := tm.call(t, tm.manA, http.MethodPost, cancel, ""); code != http.StatusNoContent {
		t.Errorf("peminta membatalkan: %d", code)
	}

	// Peminta pindah divisi: permintaan menunggu gugur, izin yang sudah ada tidak berlaku lagi.
	_, ids = tm.ask(t, tm.stafA, tm.divB, `"whiteboard"`, officeDate(2))
	g := tm.grant(t, tm.stafAID, "task", tm.divB, time.Now().Add(48*time.Hour))
	if !tm.boardHas(t, tm.stafA, fmt.Sprintf("/api/board?division=%d", tm.divB), tm.newTaskB(t, "Cek izin")) {
		t.Fatal("izin uji tidak berlaku")
	}
	divC := testdb.Division(t, tm.pool, "Finance", true)
	if _, err := tm.pool.Exec(context.Background(), `UPDATE users SET division_id = $2 WHERE id = $1`, tm.stafAID, divC); err != nil {
		t.Fatal(err)
	}
	if code := tm.call(t, tm.manB, http.MethodPost, fmt.Sprintf("/api/akses/requests/%d/approve", ids[0]), ""); code != http.StatusBadRequest {
		t.Errorf("menyetujui permintaan peminta yang pindah divisi: %d, mau 400", code)
	}
	if code := tm.call(t, tm.manB, http.MethodPost, fmt.Sprintf("/api/akses/requests/%d/revoke", g), ""); code != http.StatusNoContent {
		t.Logf("cabut izin gugur: %d", code)
	}

	// Batas harian.
	if _, err := tm.pool.Exec(context.Background(), `
		INSERT INTO access_requests (requester_id, division_id, kind, requester_division_id, until, status)
		SELECT $1, $2, 'task', $3, now() + interval '1 day', 'cancelled' FROM generate_series(1, 20)`,
		tm.spvAID, tm.divB, tm.liveServer.division); err != nil {
		t.Fatal(err)
	}
	if code, _ := tm.ask(t, tm.spvA, tm.divB, `"arsip"`, officeDate(1)); code != http.StatusBadRequest {
		t.Errorf("lewat batas harian: %d, mau 400", code)
	}
}

// Divisi tanpa Manajer aktif: permintaan ke Admin (revisi 73 jawaban c7), dan Admin bisa memutusnya; Direksi tidak.
func TestAksesP2TanpaManajer(t *testing.T) {
	tm := newAksesTeam(t)
	if _, err := tm.pool.Exec(context.Background(), `UPDATE users SET is_active = false WHERE id = $1`, tm.manBID); err != nil {
		t.Fatal(err)
	}
	var target struct {
		Approvers []string `json:"approvers"`
		Fallback  bool     `json:"fallback"`
	}
	tm.sendJSON(t, tm.stafA, http.MethodGet, fmt.Sprintf("/api/akses/divisions/%d", tm.divB), "", &target)
	if !target.Fallback || len(target.Approvers) != 1 {
		t.Errorf("penyetuju cadangan: %+v", target)
	}
	_, ids := tm.ask(t, tm.stafA, tm.divB, `"task"`, officeDate(1))
	found := false
	for _, n := range tm.notifs(t, tm.admin) {
		found = found || (n.Kind == "access_request" && n.Access != nil && n.Access.CanDecide)
	}
	if !found {
		t.Error("Admin tidak menerima permintaan ke divisi tanpa Manajer")
	}
	for _, n := range tm.notifs(t, tm.direksi) {
		if n.Kind == "access_request" {
			t.Error("Direksi masih menerima permintaan akses")
		}
	}
	if code := tm.call(t, tm.direksi, http.MethodPost, fmt.Sprintf("/api/akses/requests/%d/approve", ids[0]), ""); code == http.StatusNoContent {
		t.Error("Direksi masih bisa menyetujui")
	}
	if code := tm.call(t, tm.admin, http.MethodPost, fmt.Sprintf("/api/akses/requests/%d/approve", ids[0]), ""); code != http.StatusNoContent {
		t.Errorf("Admin menyetujui: %d", code)
	}
}

// Job satu menit: izin yang habis dilaporkan untuk access_changed, pengingat sehari sebelum habis dikirim sekali.
func TestAksesP2Ticker(t *testing.T) {
	tm := newAksesTeam(t)
	ctx := context.Background()
	soon := tm.grant(t, tm.stafAID, "task", tm.divB, time.Now().Add(3*time.Hour))
	tm.grant(t, tm.spvAID, "task", tm.divB, time.Now().Add(-30*time.Second))
	svc := akses.NewService(tm.pool)
	users, err := svc.Tick(ctx, time.Now().Add(-time.Minute), time.Now())
	if err != nil || len(users) != 1 || users[0] != tm.spvAID {
		t.Fatalf("izin habis: %v %v", users, err)
	}
	if _, err := svc.Tick(ctx, time.Now(), time.Now()); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := tm.pool.QueryRow(ctx, `SELECT count(*) FROM notifications WHERE kind = 'access_expiring' AND access_request_id = $1`, soon).Scan(&n); err != nil || n != 1 {
		t.Errorf("pengingat habis: %d %v, mau 1", n, err)
	}
}
