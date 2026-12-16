package task

import (
	"context"
	"errors"
	"testing"

	"nvm-internal/internal/testdb"
)

// Revisi 64 N2: permintaan "Minta dicek" dan "Minta dihapus" (docs/notifikasi.md bagian 3).
func TestPermintaanKePembuat(t *testing.T) {
	f := setupO2(t)
	// Penerima sub task di luar PIC task; dulu akun AI, sejak revisi 68 akun AI tidak bisa jadi PIC.
	sub := Actor{ID: testdb.User(t, f.pool, "staf.sub", "staff", f.marketing, true), Role: RoleStaff, DivisionID: f.marketing}
	ctx := context.Background()
	p := f.pool
	stafB := Actor{ID: testdb.User(t, p, "staf.b", "staff", f.marketing, true), Role: RoleStaff, DivisionID: f.marketing}
	count := func(user int64, kind, task string) int {
		t.Helper()
		var n int
		if err := p.QueryRow(ctx, `SELECT count(*) FROM notifications WHERE user_id = $1 AND kind = $2 AND task_id = $3`,
			user, kind, task).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	status := func(id int64) string {
		t.Helper()
		var s string
		if err := p.QueryRow(ctx, `SELECT status FROM task_requests WHERE id = $1`, id).Scan(&s); err != nil {
			t.Fatal(err)
		}
		return s
	}
	audits := func(task, action string) int {
		t.Helper()
		var n int
		if err := p.QueryRow(ctx, `SELECT count(*) FROM audit_logs WHERE entity = 'task' AND entity_id = $1 AND action = $2`,
			task, action).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	move := func(by Actor, id string, to Status, note string) {
		t.Helper()
		if _, err := f.svc.Move(ctx, by, id, f.version(t, id), to, note, nil); err != nil {
			t.Fatalf("%d ke %s: %v", by.ID, to, err)
		}
	}

	// Dibuat Staf A, PIC Staf C, sub task untuk staf.sub.
	id, err := f.svc.Create(ctx, f.stafA, CreateInput{Title: "Video", Urgency: "low", PICIDs: []int64{f.stafC.ID},
		Subtasks: []SubtaskFields{{Title: "Suara", PICID: sub.ID}}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.CreateRequest(ctx, stafB, id, RequestCheck, "tolong cek"); !errors.Is(err, ErrForbidden) {
		t.Errorf("bukan PIC meminta: %v, mau ErrForbidden", err)
	}
	if _, err := f.svc.CreateRequest(ctx, f.admin, id, RequestCheck, "cek"); !errors.Is(err, ErrForbidden) {
		t.Errorf("Admin meminta: %v, mau ErrForbidden", err)
	}
	if _, err := f.svc.CreateRequest(ctx, f.stafC, id, RequestCheck, "  "); !isInvalid(err) {
		t.Errorf("alasan kosong: %v, mau Validation", err)
	}
	if _, err := f.svc.CreateRequest(ctx, f.stafC, id, "arsip", "x"); !isInvalid(err) {
		t.Errorf("jenis tak dikenal: %v, mau Validation", err)
	}
	check, err := f.svc.CreateRequest(ctx, f.stafC, id, RequestCheck, "Sudah siap dicek")
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.CreateRequest(ctx, f.stafC, id, RequestCheck, "lagi"); !errors.Is(err, ErrRequestOpen) {
		t.Errorf("permintaan ganda: %v, mau ErrRequestOpen", err)
	}
	del, err := f.svc.CreateRequest(ctx, f.stafC, id, RequestDelete, "Sudah tidak dipakai")
	if err != nil {
		t.Fatal(err)
	}
	aiCheck, err := f.svc.CreateRequest(ctx, sub, id, RequestCheck, "Suara selesai")
	if err != nil {
		t.Fatalf("PIC sub task AI meminta: %v", err)
	}
	if count(f.stafA.ID, "request_check", id) != 2 || count(f.stafA.ID, "request_delete", id) != 1 ||
		count(f.manager.ID, "request_check", id) != 0 || count(f.stafC.ID, "request_check", id) != 0 {
		t.Errorf("penanggap harus pembuat saja selama ia di divisi task")
	}

	// Tolak: hanya pembuat atau pemimpin divisi; alasan wajib; tidak bisa dua kali.
	if err := f.svc.RejectRequest(ctx, stafB, id, del, "bukan urusanmu"); !errors.Is(err, ErrForbidden) {
		t.Errorf("Staf lain menolak: %v", err)
	}
	if err := f.svc.RejectRequest(ctx, f.mgrKr, id, del, "divisi lain"); !errors.Is(err, ErrForbidden) {
		t.Errorf("Manajer divisi lain menolak: %v", err)
	}
	if err := f.svc.RejectRequest(ctx, f.stafA, id, del, ""); !isInvalid(err) {
		t.Errorf("tolak tanpa alasan: %v", err)
	}
	if err := f.svc.RejectRequest(ctx, f.stafA, id, del, "Masih dipakai kampanye Januari"); err != nil {
		t.Fatal(err)
	}
	if err := f.svc.RejectRequest(ctx, f.manager, id, del, "dua kali"); !errors.Is(err, ErrRequestResolved) {
		t.Errorf("tolak yang sudah ditolak: %v", err)
	}
	if err := f.svc.RejectRequest(ctx, f.stafA, "T-0999", del, "x"); !errors.Is(err, ErrNotFound) {
		t.Errorf("task lain: %v", err)
	}
	if status(del) != "rejected" || count(f.stafC.ID, "request_rejected", id) != 1 {
		t.Errorf("tolak: status %s, notifikasi %d", status(del), count(f.stafC.ID, "request_rejected", id))
	}

	// PIC memindah status tidak menutup "Minta dicek"; pembuat yang mengembalikan untuk revisi menutupnya.
	move(f.stafC, id, OnProgress, "")
	if err := f.svc.SetSubtaskDone(ctx, sub, id, f.subtaskID(t, id, "Suara"), true); err != nil {
		t.Fatal(err)
	}
	move(f.stafC, id, Ready, "")
	if status(check) != "open" {
		t.Errorf("PIC memindah status menutup permintaan: %s", status(check))
	}
	move(f.stafA, id, OnProgress, "Warna logo salah")
	if status(check) != "done" || status(aiCheck) != "done" || count(f.stafC.ID, "request_done", id) != 1 ||
		count(sub.ID, "request_done", id) != 1 {
		t.Errorf("revisi oleh pembuat: %s %s", status(check), status(aiCheck))
	}

	// Pembuat pindah divisi: permintaan dialihkan ke Manajer dan SPV divisi task; tanpa keduanya ke Admin (revisi 73).
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := p.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`UPDATE users SET division_id = $1 WHERE id = $2`, f.creative, f.stafA.ID)
	del2, err := f.svc.CreateRequest(ctx, f.stafC, id, RequestDelete, "Proyek batal")
	if err != nil {
		t.Fatal(err)
	}
	if count(f.manager.ID, "request_delete", id) != 1 || count(f.spv.ID, "request_delete", id) != 1 ||
		count(f.stafA.ID, "request_delete", id) != 1 || count(f.pusat.ID, "request_delete", id) != 0 {
		t.Errorf("pengalihan ke pemimpin divisi salah")
	}
	// Sesi membaca divisi terbaru akun, jadi pelaku dibentuk dengan divisi barunya.
	movedA := Actor{ID: f.stafA.ID, Role: RoleStaff, DivisionID: f.creative}
	if err := f.svc.RejectRequest(ctx, movedA, id, del2, "pembuat lama"); !errors.Is(err, ErrForbidden) {
		t.Errorf("pembuat yang sudah pindah divisi menolak: %v", err)
	}
	exec(`UPDATE users SET is_active = false WHERE id = ANY($1)`, []int64{f.manager.ID, f.spv.ID})
	if _, err := f.svc.CreateRequest(ctx, sub, id, RequestCheck, "Cek ulang"); err != nil {
		t.Fatal(err)
	}
	if count(f.pusat.ID, "request_check", id) != 1 {
		t.Errorf("divisi tanpa pemimpin: Admin tidak menerima")
	}
	exec(`UPDATE users SET is_active = true WHERE id = ANY($1)`, []int64{f.manager.ID, f.spv.ID})

	// Hapus menutup semua permintaan terbuka (done) dan mengabari pemintanya.
	if err := f.svc.Delete(ctx, f.manager, id, f.version(t, id)); err != nil {
		t.Fatal(err)
	}
	if status(del2) != "done" || count(f.stafC.ID, "request_done", id) != 2 {
		t.Errorf("hapus: status %s, kabar %d", status(del2), count(f.stafC.ID, "request_done", id))
	}
	if audits(id, "task_request_created") != 5 || audits(id, "task_request_rejected") != 1 || audits(id, "task_request_done") != 4 {
		t.Errorf("audit: dibuat %d, ditolak %d, selesai %d", audits(id, "task_request_created"),
			audits(id, "task_request_rejected"), audits(id, "task_request_done"))
	}
	if _, err := f.svc.CreateRequest(ctx, f.stafC, id, RequestCheck, "x"); !errors.Is(err, ErrNotFound) {
		t.Errorf("meminta di task terhapus: %v", err)
	}

	// Completed menutup sisa permintaan (closed); task Completed tidak menerima permintaan baru. Pembuat yang
	// sekaligus PIC tidak bisa meminta ke dirinya sendiri.
	id2, err := f.svc.Create(ctx, f.manager, CreateInput{Title: "Poster", Urgency: "low", PICIDs: []int64{f.stafC.ID, f.manager.ID}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.CreateRequest(ctx, f.manager, id2, RequestCheck, "x"); !errors.Is(err, ErrForbidden) {
		t.Errorf("pembuat meminta ke dirinya: %v", err)
	}
	del3, err := f.svc.CreateRequest(ctx, f.stafC, id2, RequestDelete, "Ganti konsep")
	if err != nil {
		t.Fatal(err)
	}
	move(f.stafC, id2, OnProgress, "")
	move(f.stafC, id2, Ready, "")
	move(f.manager, id2, Completed, "")
	if status(del3) != "closed" || audits(id2, "task_request_closed") != 1 {
		t.Errorf("Completed: status %s", status(del3))
	}
	if _, err := f.svc.CreateRequest(ctx, f.stafC, id2, RequestCheck, "x"); !errors.Is(err, ErrRequestTaskClosed) {
		t.Errorf("meminta di task Completed: %v", err)
	}
}

func (f fixture) subtaskID(t *testing.T, id, title string) int64 {
	t.Helper()
	d, err := f.svc.Get(context.Background(), id)
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range d.Subtasks {
		if s.Title == title {
			return s.ID
		}
	}
	t.Fatalf("sub task %q tidak ada", title)
	return 0
}
