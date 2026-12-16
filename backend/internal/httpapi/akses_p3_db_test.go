package httpapi

import (
	"context"
	"fmt"
	"net/http"
	"testing"
	"time"
)

// Revisi 68 P3 (docs/akses.md bagian 7): event /tasks/ws hanya ke koneksi yang boleh melihat task. Izin yang
// disetujui membuka event tanpa menyambung ulang, pencabutan menutupnya, dan yang kehilangan task menerima task_gone.
func TestAksesP3TaskLive(t *testing.T) {
	tm := newAksesTeam(t)
	dial := func(c *http.Client) chan map[string]any {
		t.Helper()
		conn, _, err := tm.dialTasks(t, c, tm.srv.URL)
		if err != nil {
			t.Fatal(err)
		}
		return events(t, conn)
	}
	stafA, stafB, direksi, cocom := dial(tm.stafA), dial(tm.stafB), dial(tm.direksi), dial(tm.cocom)
	time.Sleep(100 * time.Millisecond)

	// next melewati pesan lonceng (notif) dan mengembalikan pesan task, task_gone, atau access_changed berikutnya.
	next := func(ch chan map[string]any, wait time.Duration) map[string]any {
		deadline := time.Now().Add(wait)
		for {
			left := time.Until(deadline)
			if left <= 0 {
				return nil
			}
			m := nextEvent(ch, left)
			if m == nil || m["t"] != "notif" {
				return m
			}
		}
	}
	want := func(step string, ch chan map[string]any, typ, id string) map[string]any {
		t.Helper()
		m := next(ch, 3*time.Second)
		if m == nil || m["t"] != typ || (id != "" && m["task_id"] != id) {
			t.Fatalf("%s: mau %s %s, dapat %v", step, typ, id, m)
		}
		return m
	}
	none := func(step string, ch chan map[string]any) {
		t.Helper()
		if m := next(ch, 400*time.Millisecond); m != nil {
			t.Fatalf("%s: pesan yang tidak semestinya %v", step, m)
		}
	}

	id := tm.newTaskB(t, "Brief Creative")
	want("buat: Staf B", stafB, "task", id)
	want("buat: Direksi", direksi, "task", id)
	none("buat: cocom divisi lain", cocom) // revisi 73 keputusan 9
	none("buat: Staf A divisi lain", stafA)

	version := 1
	edit := func(step string, pics string) {
		t.Helper()
		// Judul selalu berubah: PUT tanpa perubahan tidak menaikkan versi.
		body := fmt.Sprintf(`{"version":%d,"title":"Brief Creative %d","urgency":"high","pic_ids":[%s]}`, version, version, pics)
		if code := tm.call(t, tm.manB, http.MethodPut, "/api/tasks/"+id, body); code != http.StatusOK && code != http.StatusNoContent {
			t.Fatalf("%s: ubah task %d", step, code)
		}
		version++
	}

	// Izin Task disetujui: Staf A mendapat access_changed lalu event berikutnya, tanpa menyambung ulang.
	code, ids := tm.ask(t, tm.stafA, tm.divB, `"task"`, officeDate(2))
	if code != http.StatusCreated {
		t.Fatalf("minta akses: %d", code)
	}
	if code := tm.call(t, tm.manB, http.MethodPost, fmt.Sprintf("/api/akses/requests/%d/approve", ids[0]), ""); code != http.StatusNoContent {
		t.Fatalf("setujui: %d", code)
	}
	want("setujui", stafA, "access_changed", "")
	edit("sesudah izin", fmt.Sprint(tm.stafBID))
	want("sesudah izin: Staf A", stafA, "task", id)
	want("sesudah izin: Staf B", stafB, "task", id)

	// Dicabut: event berikutnya tidak lagi sampai. Izin hanya untuk melihat, jadi tidak ada task_gone (halaman sudah
	// dimuat ulang lewat access_changed).
	if code := tm.call(t, tm.manB, http.MethodPost, fmt.Sprintf("/api/akses/requests/%d/revoke", ids[0]), ""); code != http.StatusNoContent {
		t.Fatalf("cabut: %d", code)
	}
	want("cabut", stafA, "access_changed", "")
	edit("sesudah cabut", fmt.Sprint(tm.stafBID))
	want("sesudah cabut: Staf B", stafB, "task", id)
	none("sesudah cabut: Staf A", stafA)

	// PIC lama dari divisi lain (data sebelum revisi 68) dilepas: menerima task_gone tanpa isi, lalu tidak apa-apa lagi.
	if _, err := tm.pool.Exec(context.Background(),
		`INSERT INTO task_assignees (task_id, user_id, assigned_by) VALUES ($1, $2, $3)`, id, tm.stafAID, tm.manBID); err != nil {
		t.Fatal(err)
	}
	edit("PIC lintas divisi tetap", fmt.Sprintf("%d,%d", tm.stafBID, tm.stafAID))
	want("terkait: Staf A", stafA, "task", id)
	want("terkait: Staf B", stafB, "task", id)
	edit("lepas PIC lintas divisi", fmt.Sprint(tm.stafBID))
	gone := want("dilepas: Staf A", stafA, "task_gone", id)
	if len(gone) != 2 {
		t.Fatalf("task_gone membawa isi: %v", gone)
	}
	want("dilepas: Staf B", stafB, "task", id)
	edit("sesudah dilepas", fmt.Sprint(tm.stafBID))
	none("sesudah dilepas: Staf A", stafA)
}

// Revisi 68 P3: join papan divisi lain tanpa izin dijawab no_access tanpa kehadiran; dengan izin boleh bergabung, dan
// pencabutan mengeluarkan klien dari papan itu seketika (kehadirannya hilang dari klien lain).
func TestAksesP3WhiteboardWS(t *testing.T) {
	tm := newAksesTeam(t)
	homeB := tm.wbHome(t, tm.manB)
	ownB, _, err := tm.dialWb(t, tm.manB, tm.srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	wsSend(t, ownB, map[string]any{"t": "join", "board": homeB})
	wsWait(t, ownB, "presence")

	a, _, err := tm.dialWb(t, tm.stafA, tm.srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	wsSend(t, a, map[string]any{"t": "join", "board": homeB})
	if m := wsWait(t, a, "no_access"); m["board"] != homeB {
		t.Fatalf("join tanpa izin: %v", m)
	}

	code, ids := tm.ask(t, tm.stafA, tm.divB, `"whiteboard"`, officeDate(1))
	if code != http.StatusCreated {
		t.Fatalf("minta akses: %d", code)
	}
	if code := tm.call(t, tm.manB, http.MethodPost, fmt.Sprintf("/api/akses/requests/%d/approve", ids[0]), ""); code != http.StatusNoContent {
		t.Fatalf("setujui: %d", code)
	}
	wsSend(t, a, map[string]any{"t": "join", "board": homeB})
	if p := wsWait(t, a, "presence"); len(p["people"].([]any)) != 2 {
		t.Fatalf("kehadiran sesudah izin: %v", p)
	}
	// Izin hanya lihat: menulis lewat WS ditolak.
	wsSend(t, a, map[string]any{"t": "select", "ids": []string{}})
	if d := wsWait(t, a, "denied"); d["for"] != "select" {
		t.Fatalf("tulis dengan izin lihat: %v", d)
	}

	if code := tm.call(t, tm.manB, http.MethodPost, fmt.Sprintf("/api/akses/requests/%d/revoke", ids[0]), ""); code != http.StatusNoContent {
		t.Fatalf("cabut: %d", code)
	}
	if m := wsWait(t, a, "no_access"); m["board"] != homeB {
		t.Fatalf("dikeluarkan sesudah cabut: %v", m)
	}
	for {
		p := wsWait(t, ownB, "presence")
		if len(p["people"].([]any)) == 1 {
			break
		}
	}
}
