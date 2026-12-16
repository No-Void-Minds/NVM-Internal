package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"testing"

	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/testdb"
)

// Revisi 73 keputusan 9 (perubahan 2026-12-16): akun layanan hanya melihat divisinya sendiri dan meminta izin untuk
// divisi lain seperti peran lain. Perannya manager, tetapi ia tidak pernah diperlakukan sebagai Manajer: bukan PIC
// task Direksi, bukan penyetuju izin lihat atau pinjaman, bukan penerima notifikasi pemimpin, tidak memanggil dan
// tidak dipanggil, dan tidak ikut melihat task karena PIC pinjaman dari divisinya.
func TestAksesR73CocomHanyaDivisinya(t *testing.T) {
	tm := newAksesTeam(t)
	ctx := context.Background()
	q := sqlc.New(tm.pool)
	// Kasus terberat: cocom satu-satunya "manager" di Commerce, jadi semua jalur Manajer harus jatuh ke Admin.
	commerce := testdb.Division(t, tm.pool, "Commerce", true)
	if _, err := tm.pool.Exec(ctx, `UPDATE users SET division_id = $1 WHERE id = $2`, commerce, tm.cocomID); err != nil {
		t.Fatal(err)
	}
	stafCID := testdb.User(t, tm.pool, "staf.c", "staff", commerce, true)
	stafC := tm.login(t, "staf.c", testdb.Password)
	taskB := tm.newTaskB(t, "Brief Creative")

	// Lihat: divisi sendiri terbuka, divisi lain dan Hub tertutup, ekspor hanya Commerce.
	if st, code := tm.errCode(t, tm.cocom, fmt.Sprintf("/api/board?division=%d", tm.divB)); st != http.StatusForbidden || code != CodeNoAccess {
		t.Errorf("cocom papan Creative: %d %s, mau 403 no_access", st, code)
	}
	for _, tc := range []struct {
		path string
		want int
	}{
		{fmt.Sprintf("/api/board?division=%d", commerce), http.StatusOK},
		{fmt.Sprintf("/api/activities/export?from=2026-12-07&to=2026-12-11&division=%d", commerce), http.StatusOK},
		{fmt.Sprintf("/api/activities/export?from=2026-12-07&to=2026-12-11&division=%d", tm.divB), http.StatusForbidden},
		{"/api/activities/export?from=2026-12-07&to=2026-12-11", http.StatusOK}, // tanpa filter: divisinya sendiri
		{fmt.Sprintf("/api/activities?date=2026-12-11&division=%d", tm.divB), http.StatusForbidden},
		{fmt.Sprintf("/api/timeline/events?month=2026-12&division=%d", tm.divB), http.StatusForbidden},
	} {
		if code := tm.call(t, tm.cocom, http.MethodGet, tc.path, ""); code != tc.want {
			t.Errorf("cocom %s: %d, mau %d", tc.path, code, tc.want)
		}
	}
	if code := tm.call(t, tm.cocom, http.MethodGet, "/api/tasks/"+taskB, ""); code == http.StatusOK {
		t.Error("cocom membaca task Creative tanpa izin")
	}
	if st, _ := tm.errCode(t, tm.cocom, "/api/whiteboard/boards/root"); st != http.StatusForbidden {
		t.Errorf("cocom Hub: %d, mau 403", st)
	}
	var me struct {
		User struct {
			SeesAll   bool `json:"sees_all"`
			CanSeeHub bool `json:"can_see_hub"`
			CanAsk    bool `json:"can_ask_access"`
			CanDecide bool `json:"can_decide_access"`
		} `json:"user"`
	}
	if code := tm.sendJSON(t, tm.cocom, http.MethodGet, "/api/auth/me", "", &me); code != http.StatusOK ||
		me.User.SeesAll || me.User.CanSeeHub || !me.User.CanAsk || me.User.CanDecide {
		t.Errorf("sesi cocom: %d %+v", code, me.User)
	}

	// Izin lihat lewat permintaan seperti peran lain: Manajer Creative menyetujui, task Creative terbuka.
	code, ids := tm.ask(t, tm.cocom, tm.divB, `"task"`, officeDate(2))
	if code != http.StatusCreated || len(ids) != 1 {
		t.Fatalf("cocom meminta akses: %d %v", code, ids)
	}
	if code := tm.call(t, tm.manB, http.MethodPost, fmt.Sprintf("/api/akses/requests/%d/approve", ids[0]), ""); code != http.StatusNoContent {
		t.Fatalf("Manajer B menyetujui cocom: %d", code)
	}
	if code := tm.call(t, tm.cocom, http.MethodGet, "/api/tasks/"+taskB, ""); code != http.StatusOK {
		t.Errorf("cocom dengan izin membaca task Creative: %d", code)
	}
	if code := tm.call(t, tm.cocom, http.MethodPost, "/api/tasks", `{"title":"x","urgency":"low","pic_ids":[]}`); code != http.StatusForbidden {
		t.Errorf("cocom tetap hanya baca: %d, mau 403", code)
	}

	// Bukan PIC task Direksi walau perannya manager.
	body := fmt.Sprintf(`{"title":"Rekap AI","urgency":"high","pic_ids":[%d]}`, tm.cocomID)
	if code := tm.call(t, tm.direksi, http.MethodPost, "/api/tasks", body); code != http.StatusBadRequest {
		t.Errorf("task Direksi ke cocom: %d, mau 400", code)
	}

	// Bukan penyetuju izin lihat ke Commerce: penyetujunya Admin (cadangan), notifikasi ke Admin saja.
	var target struct {
		Approvers []string `json:"approvers"`
		Fallback  bool     `json:"fallback"`
	}
	if code := tm.sendJSON(t, tm.stafA, http.MethodGet, fmt.Sprintf("/api/akses/divisions/%d", commerce), "", &target); code != http.StatusOK ||
		!target.Fallback || slices.Contains(target.Approvers, "cocom") || len(target.Approvers) == 0 {
		t.Errorf("penyetuju Commerce: %d %+v, mau Admin saja", code, target)
	}
	code, ids = tm.ask(t, tm.stafA, commerce, `"task"`, officeDate(2))
	if code != http.StatusCreated {
		t.Fatalf("Staf A meminta akses Commerce: %d", code)
	}
	hasKind := func(c *http.Client, kind string) bool {
		return slices.ContainsFunc(tm.notifs(t, c), func(n aksesNotif) bool { return n.Kind == kind })
	}
	if hasKind(tm.cocom, "access_request") || !hasKind(tm.admin, "access_request") {
		t.Error("permintaan ke Commerce harus ke Admin, bukan cocom")
	}
	if code := tm.call(t, tm.cocom, http.MethodPost, fmt.Sprintf("/api/akses/requests/%d/approve", ids[0]), ""); code != http.StatusForbidden {
		t.Errorf("cocom menyetujui: %d, mau 403", code)
	}
	if code := tm.call(t, tm.admin, http.MethodPost, fmt.Sprintf("/api/akses/requests/%d/approve", ids[0]), ""); code != http.StatusNoContent {
		t.Errorf("Admin menyetujui: %d", code)
	}

	// Bukan penyetuju pinjaman PIC dari Commerce dan tidak ikut melihat task peminjam.
	var created struct {
		ID string `json:"id"`
	}
	body = fmt.Sprintf(`{"title":"Pinjam Commerce","urgency":"high","pic_ids":[%d]}`, stafCID)
	if code := tm.sendJSON(t, tm.manA, http.MethodPost, "/api/tasks", body, &created); code != http.StatusCreated {
		t.Fatalf("Manajer A meminjam Staf C: %d", code)
	}
	var borrow int64
	if err := tm.pool.QueryRow(ctx, `SELECT id FROM pic_borrows WHERE task_id = $1 AND status = 'pending'`, created.ID).Scan(&borrow); err != nil {
		t.Fatal(err)
	}
	if hasKind(tm.cocom, "borrow_request") || !hasKind(tm.admin, "borrow_request") {
		t.Error("pinjaman dari Commerce harus ke Admin, bukan cocom")
	}
	if code := tm.call(t, tm.cocom, http.MethodPost, fmt.Sprintf("/api/akses/borrows/%d/approve", borrow), ""); code < 400 {
		t.Errorf("cocom menyetujui pinjaman: %d", code)
	}
	if code := tm.call(t, tm.admin, http.MethodPost, fmt.Sprintf("/api/akses/borrows/%d/approve", borrow), ""); code >= 400 {
		t.Fatalf("Admin menyetujui pinjaman: %d", code)
	}
	if code := tm.call(t, tm.cocom, http.MethodGet, "/api/tasks/"+created.ID, ""); code == http.StatusOK {
		t.Error("cocom melihat task Marketing karena PIC pinjaman dari Commerce")
	}

	// Tidak memanggil dan tidak ada di daftar yang bisa dipanggil.
	if code, b := tm.rawSend(t, stafC, http.MethodGet, "/api/panggil/targets", ""); code != http.StatusOK || strings.Contains(b, `"username":"cocom"`) {
		t.Errorf("daftar panggil Commerce: %d, cocom ikut: %v", code, strings.Contains(b, `"username":"cocom"`))
	}
	if code := tm.call(t, tm.cocom, http.MethodPost, "/api/panggil", `{"everyone":true,"message":"Rapat"}`); code != http.StatusForbidden {
		t.Errorf("cocom memanggil: %d, mau 403", code)
	}

	// Notifikasi pemimpin divisi (Ready, pengingat, penanggap permintaan) tidak pernah ke cocom.
	body = fmt.Sprintf(`{"title":"Task Commerce","urgency":"low","pic_ids":[%d],"division_id":%d}`, stafCID, commerce)
	if code := tm.sendJSON(t, tm.admin, http.MethodPost, "/api/tasks", body, &created); code != http.StatusCreated {
		t.Fatalf("Admin membuat task Commerce: %d", code)
	}
	ready, err := q.ReadyRecipients(ctx, created.ID)
	if err != nil {
		t.Fatal(err)
	}
	responders, err := q.RequestResponders(ctx, created.ID)
	if err != nil {
		t.Fatal(err)
	}
	if slices.Contains(ready, tm.cocomID) || slices.Contains(responders, tm.cocomID) || !slices.Contains(responders, tm.adminID) {
		t.Errorf("penerima Ready %v, penanggap %v: cocom tidak boleh ikut, Admin cadangan", ready, responders)
	}
}
