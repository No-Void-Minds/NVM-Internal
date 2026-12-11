package task

import (
	"context"
	"testing"

	"nvm-internal/internal/testdb"
)

// Revisi 64 N1: penerima notifikasi otomatis (docs/notifikasi.md bagian 3). Pelaku tidak menerima, akun nonaktif
// tidak menerima, PIC task yang juga PIC sub task hanya sekali per transaksi, PIC lama tidak dikirimi lagi, Ready ke
// pembuat dan pemimpin divisi task tanpa Direksi, revisi ke PIC task dan PIC sub task yang dibuka lagi, Completed ke
// semua PIC.
func TestNotifikasiOtomatis(t *testing.T) {
	f := setupO2(t)
	// Penerima sub task di luar PIC task; dulu akun AI, sejak revisi 68 akun AI tidak bisa jadi PIC.
	sub := Actor{ID: testdb.User(t, f.pool, "staf.sub", "staff", f.marketing, true), Role: RoleStaff, DivisionID: f.marketing}
	ctx := context.Background()
	p := f.pool
	spvOff := testdb.User(t, p, "spv.off", "spv", f.marketing, false)
	stafD := Actor{ID: testdb.User(t, p, "staf.d", "staff", f.marketing, true), Role: RoleStaff, DivisionID: f.marketing}
	count := func(user int64, kind, task string) int {
		t.Helper()
		var n int
		if err := p.QueryRow(ctx, `SELECT count(*) FROM notifications WHERE user_id = $1 AND kind = $2 AND task_id = $3`,
			user, kind, task).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	want := func(label, kind, task string, users map[int64]int) {
		t.Helper()
		for u, n := range users {
			if got := count(u, kind, task); got != n {
				t.Errorf("%s: user %d dapat %d %s, mau %d", label, u, got, kind, n)
			}
		}
	}

	id, err := f.svc.Create(ctx, f.manager, CreateInput{
		Title: "Video launching", Urgency: "high", PICIDs: []int64{f.stafA.ID, f.stafC.ID, f.manager.ID},
		Subtasks: []SubtaskFields{{Title: "Naskah", PICID: f.stafA.ID}, {Title: "Sulih suara", PICID: sub.ID}},
	})
	if err != nil {
		t.Fatal(err)
	}
	want("buat task", "pic_task", id, map[int64]int{f.stafA.ID: 1, f.stafC.ID: 1, f.manager.ID: 0})
	want("buat task", "pic_subtask", id, map[int64]int{f.stafA.ID: 0, sub.ID: 1})

	if _, err := f.svc.AddSubtask(ctx, f.manager, id, SubtaskFields{Title: "Thumbnail", PICID: f.stafA.ID}); err != nil {
		t.Fatal(err)
	}
	want("tambah sub task", "pic_subtask", id, map[int64]int{f.stafA.ID: 1})

	d, err := f.svc.Get(ctx, id)
	if err != nil {
		t.Fatal(err)
	}
	subs := make([]SubtaskInput, len(d.Subtasks))
	for i, s := range d.Subtasks {
		subs[i] = SubtaskInput{ID: s.ID, Title: s.Title}
	}
	if _, err := f.svc.Update(ctx, f.manager, id, UpdateInput{
		Version: d.Task.Version, Title: d.Task.Title, Urgency: "high", Subtasks: subs,
		PICIDs: []int64{f.stafA.ID, f.stafC.ID, f.manager.ID, stafD.ID},
	}); err != nil {
		t.Fatal(err)
	}
	want("ubah PIC", "pic_task", id, map[int64]int{stafD.ID: 1, f.stafA.ID: 1, f.stafC.ID: 1})

	move := func(by Actor, to Status, note string, reopen []int64) {
		t.Helper()
		if _, err := f.svc.Move(ctx, by, id, f.version(t, id), to, note, reopen); err != nil {
			t.Fatalf("%d ke %s: %v", by.ID, to, err)
		}
	}
	checkAll := func() {
		t.Helper()
		d, err := f.svc.Get(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		for _, s := range d.Subtasks {
			if !s.DoneAt.Valid {
				// Sub task milik orang lain dicentang pemiliknya.
				by := f.manager
				if s.Title == "Sulih suara" {
					by = sub
				}
				if err := f.svc.SetSubtaskDone(ctx, by, id, s.ID, true); err != nil {
					t.Fatal(err)
				}
			}
		}
	}
	move(f.stafA, OnProgress, "", nil)
	checkAll()
	move(f.stafA, Ready, "", nil)
	want("Ready", "task_ready", id, map[int64]int{
		f.manager.ID: 1, f.spv.ID: 1, spvOff: 0, f.direksi.ID: 0, f.mgrKr.ID: 0, f.stafA.ID: 0, f.stafC.ID: 0, sub.ID: 0,
	})
	if n := count(f.stafA.ID, "task_revision", id) + count(f.stafA.ID, "task_completed", id); n != 0 {
		t.Errorf("Requested ke On Progress dan Ready tidak boleh mengirim revisi atau Completed: %d", n)
	}

	// Sub task staf.sub dibuka lagi: dia bukan PIC task, tetapi menerima karena sub task-nya direvisi.
	var aiSub int64
	d, _ = f.svc.Get(ctx, id)
	for _, s := range d.Subtasks {
		if s.Title == "Sulih suara" {
			aiSub = s.ID
		}
	}
	move(f.manager, OnProgress, "Suara kurang jelas", []int64{aiSub})
	want("revisi", "task_revision", id, map[int64]int{
		f.stafA.ID: 1, f.stafC.ID: 1, stafD.ID: 1, sub.ID: 1, f.manager.ID: 0, f.spv.ID: 0,
	})

	checkAll()
	move(f.stafA, Ready, "", nil)
	if _, err := p.Exec(ctx, `UPDATE users SET is_active = false WHERE id = $1`, stafD.ID); err != nil {
		t.Fatal(err)
	}
	move(f.manager, Completed, "", nil)
	want("Completed", "task_completed", id, map[int64]int{
		f.stafA.ID: 1, f.stafC.ID: 1, sub.ID: 1, stafD.ID: 0, f.manager.ID: 0, f.spv.ID: 0,
	})

}

// Pembuat yang sudah pindah divisi kehilangan hak pembuat (O2), jadi tidak lagi menerima task_ready.
func TestNotifikasiReadyPembuatPindahDivisi(t *testing.T) {
	f := setupO2(t)
	ctx := context.Background()
	id, err := f.svc.Create(ctx, f.stafA, CreateInput{Title: "Poster", Urgency: "low", PICIDs: []int64{f.stafC.ID}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `UPDATE users SET division_id = $1 WHERE id = $2`, f.creative, f.stafA.ID); err != nil {
		t.Fatal(err)
	}
	for _, to := range []Status{OnProgress, Ready} {
		if _, err := f.svc.Move(ctx, f.stafC, id, f.version(t, id), to, "", nil); err != nil {
			t.Fatal(err)
		}
	}
	var n int
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM notifications WHERE user_id = $1 AND kind = 'task_ready'`,
		f.stafA.ID).Scan(&n); err != nil {
		t.Fatal(err)
	}
	if n != 0 {
		t.Fatalf("pembuat yang pindah divisi menerima task_ready: %d", n)
	}
}
