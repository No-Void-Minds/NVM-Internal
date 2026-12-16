package task

import (
	"context"
	"errors"
	"testing"

	"nvm-internal/internal/testdb"
)

func borrowOf(t *testing.T, f o2, task string, user int64) (id int64, status string) {
	t.Helper()
	if err := f.pool.QueryRow(context.Background(), `SELECT id, status FROM pic_borrows WHERE task_id = $1 AND user_id = $2
		ORDER BY id DESC LIMIT 1`, task, user).Scan(&id, &status); err != nil {
		t.Fatalf("pinjaman %s untuk %d: %v", task, user, err)
	}
	return id, status
}

func notifCount(t *testing.T, f o2, user int64, kind, task string) int {
	t.Helper()
	var n int
	if err := f.pool.QueryRow(context.Background(), `SELECT count(*) FROM notifications WHERE user_id = $1 AND kind = $2
		AND task_id = $3`, user, kind, task).Scan(&n); err != nil {
		t.Fatal(err)
	}
	return n
}

// Revisi 68 P4: PIC dari divisi lain menunggu persetujuan Manajer divisinya, tidak menjadi PIC dan tidak diberi tahu
// sampai disetujui. Disetujui: dipasang dan diberi tahu. Ditolak: pembuat diberi tahu, task tanpa PIC tidak dimulai.
func TestPinjamPICTask(t *testing.T) {
	f := setupO2(t)
	ctx := context.Background()
	id, err := f.svc.Create(ctx, f.manager, CreateInput{Title: "Video launching", Urgency: "low", PICIDs: []int64{f.stafKr.ID}})
	if err != nil {
		t.Fatalf("PIC Creative di task Marketing: %v", err)
	}
	d, _ := f.svc.Get(ctx, id)
	if len(d.Assignees) != 0 || len(d.Borrows) != 1 || d.Borrows[0].DivisionName != "Creative" {
		t.Fatalf("PIC aktif %d, menunggu %v; mau 0 aktif dan 1 menunggu Creative", len(d.Assignees), d.Borrows)
	}
	if notifCount(t, f, f.stafKr.ID, "pic_task", id) != 0 || notifCount(t, f, f.mgrKr.ID, NotifBorrowRequest, id) != 1 {
		t.Error("PIC menunggu tidak boleh mendapat pic_task; Manajer Creative harus mendapat borrow_request")
	}
	if _, err := f.svc.Move(ctx, f.manager, id, f.version(t, id), OnProgress, "", nil); !isInvalid(err) {
		t.Errorf("mulai task tanpa PIC aktif: %v, mau Validation", err)
	}
	// Menyimpan form dengan PIC yang masih menunggu tidak membuat permintaan baru.
	if _, err := f.svc.Update(ctx, f.manager, id, UpdateInput{Version: f.version(t, id), Title: "Video launching Q1",
		Urgency: "low", PICIDs: []int64{f.stafKr.ID}}); err != nil {
		t.Fatalf("simpan ulang dengan PIC menunggu: %v", err)
	}
	bid, status := borrowOf(t, f, id, f.stafKr.ID)
	if status != "pending" {
		t.Fatalf("status %s, mau pending", status)
	}

	for _, a := range []Actor{f.manager, f.stafKr, f.pusat} {
		if _, err := f.svc.DecideBorrow(ctx, a, bid, true, ""); !errors.Is(err, ErrBorrowNotFound) {
			t.Errorf("bukan penyetuju (%d) menyetujui: %v, mau ErrBorrowNotFound", a.ID, err)
		}
	}
	if _, err := f.svc.DecideBorrow(ctx, f.mgrKr, bid, false, " "); !isInvalid(err) {
		t.Errorf("tolak tanpa alasan: %v, mau Validation", err)
	}
	if _, err := f.svc.DecideBorrow(ctx, f.mgrKr, bid, true, ""); err != nil {
		t.Fatalf("Manajer Creative menyetujui: %v", err)
	}
	d, _ = f.svc.Get(ctx, id)
	if len(d.Assignees) != 1 || len(d.Borrows) != 0 {
		t.Fatalf("sesudah disetujui: aktif %d, menunggu %d", len(d.Assignees), len(d.Borrows))
	}
	if notifCount(t, f, f.stafKr.ID, "pic_task", id) != 1 || notifCount(t, f, f.manager.ID, NotifBorrowApproved, id) != 1 {
		t.Error("disetujui: PIC harus mendapat pic_task dan pembuat borrow_approved")
	}
	var shown bool
	if err := f.pool.QueryRow(ctx, `SELECT task_borrowed_into($1, $2)`, id, f.creative).Scan(&shown); err != nil || !shown {
		t.Errorf("task_borrowed_into Creative %v %v, mau true", shown, err)
	}
	if _, err := f.svc.DecideBorrow(ctx, f.mgrKr, bid, false, "x"); !isInvalid(err) {
		t.Errorf("memutus dua kali: %v, mau Validation", err)
	}
	// PIC pinjaman yang disetujui memakai aturan Staf di task itu: boleh memulai.
	if _, err := f.svc.Move(ctx, f.stafKr, id, f.version(t, id), OnProgress, "", nil); err != nil {
		t.Errorf("PIC pinjaman memulai task: %v", err)
	}

	// Dilepas dari form: pinjaman ditutup, kartu tidak lagi tampil di papan Creative.
	if _, err := f.svc.Update(ctx, f.manager, id, UpdateInput{Version: f.version(t, id), Title: "Video launching Q1",
		Urgency: "low", PICIDs: []int64{f.stafA.ID}}); err != nil {
		t.Fatal(err)
	}
	if _, status := borrowOf(t, f, id, f.stafKr.ID); status != "withdrawn" {
		t.Errorf("status sesudah dilepas %s, mau withdrawn", status)
	}

	// Ditolak: tidak dipasang, pembuat diberi tahu dengan alasan.
	id2, err := f.svc.Create(ctx, f.stafA, CreateInput{Title: "Poster", Urgency: "low", PICIDs: []int64{f.stafKr.ID}})
	if err != nil {
		t.Fatal(err)
	}
	bid2, _ := borrowOf(t, f, id2, f.stafKr.ID)
	if _, err := f.svc.DecideBorrow(ctx, f.mgrKr, bid2, false, "Sedang penuh minggu ini"); err != nil {
		t.Fatal(err)
	}
	d, _ = f.svc.Get(ctx, id2)
	if len(d.Assignees) != 0 || len(d.Borrows) != 0 || notifCount(t, f, f.stafA.ID, NotifBorrowRejected, id2) != 1 {
		t.Errorf("ditolak: aktif %d, menunggu %d, notifikasi tolak ke pembuat harus satu", len(d.Assignees), len(d.Borrows))
	}
}

// Manajer bisa dipinjam; satu-satunya Manajer divisinya menyetujui sendiri. Pelaku yang penyetuju divisi PIC langsung
// memasang tanpa menunggu. Penerima sub task dari divisi lain juga menunggu.
func TestPinjamManajerDanSubtask(t *testing.T) {
	f := setupO2(t)
	ctx := context.Background()
	id, err := f.svc.Create(ctx, f.manager, CreateInput{Title: "Kampanye", Urgency: "low", PICIDs: []int64{f.stafA.ID, f.mgrKr.ID}})
	if err != nil {
		t.Fatal(err)
	}
	bid, _ := borrowOf(t, f, id, f.mgrKr.ID)
	if _, err := f.svc.DecideBorrow(ctx, f.mgrKr, bid, true, ""); err != nil {
		t.Fatalf("Manajer yang dipinjam menyetujui sendiri: %v", err)
	}

	// Manajer Creative membuat task Creative dengan PIC Marketing: menunggu Manajer Marketing.
	idKr, err := f.svc.Create(ctx, f.mgrKr, CreateInput{Title: "Desain", Urgency: "low", PICIDs: []int64{f.stafKr.ID, f.stafA.ID}})
	if err != nil {
		t.Fatal(err)
	}
	if _, status := borrowOf(t, f, idKr, f.stafA.ID); status != "pending" {
		t.Errorf("PIC Marketing di task Creative: %s, mau pending", status)
	}
	// Admin memilih PIC dari divisi tanpa Manajer: Admin penyetuju cadangan (revisi 73), jadi langsung disetujui.
	sales := testdb.Division(t, f.pool, "Sales", true)
	stafS := testdb.User(t, f.pool, "staf.s", "staff", sales, true)
	idD, err := f.svc.Create(ctx, f.pusat, CreateInput{Title: "Brosur", Urgency: "low", DivisionID: f.creative, PICIDs: []int64{stafS}})
	if err != nil {
		t.Fatal(err)
	}
	if _, status := borrowOf(t, f, idD, stafS); status != "approved" {
		t.Errorf("Admin untuk divisi tanpa Manajer: %s, mau approved", status)
	}

	sid, err := f.svc.AddSubtask(ctx, f.manager, id, SubtaskFields{Title: "Ilustrasi", PICID: f.stafKr.ID})
	if err != nil {
		t.Fatalf("penerima sub task dari Creative: %v", err)
	}
	d, _ := f.svc.Get(ctx, id)
	if len(d.Borrows) != 1 || !d.Borrows[0].SubtaskID.Valid || d.Borrows[0].SubtaskID.Int64 != sid {
		t.Fatalf("pinjaman sub task %v", d.Borrows)
	}
	if _, err := f.svc.DecideBorrow(ctx, f.mgrKr, d.Borrows[0].ID, true, ""); err != nil {
		t.Fatal(err)
	}
	d, _ = f.svc.Get(ctx, id)
	for _, st := range d.Subtasks {
		if st.ID == sid && (len(st.Assignees) != 1 || st.Assignees[0].ID != f.stafKr.ID) {
			t.Errorf("PIC sub task sesudah disetujui %v", st.Assignees)
		}
	}
}

// Jawaban e7: persetujuan sekali untuk seluruh seri; kemunculan berikutnya memakai PIC itu tanpa permintaan baru.
func TestPinjamSeri(t *testing.T) {
	f := setupO2(t)
	ctx := context.Background()
	first, sid := newSeriesTask(t, f.fixture, "2026-11-20", CreateInput{
		Title: "Laporan harian", Urgency: "medium", PICIDs: []int64{f.stafA.ID, f.stafKr.ID}, Schedule: &ScheduleInput{Freq: FreqDaily},
	})
	bid, _ := borrowOf(t, f, first, f.stafKr.ID)
	if _, err := f.svc.DecideBorrow(ctx, f.mgrKr, bid, true, ""); err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.CreateDueOccurrences(ctx, at("2026-11-21")); err != nil {
		t.Fatal(err)
	}
	var next string
	if err := f.pool.QueryRow(ctx, `SELECT id FROM tasks WHERE series_id = $1 AND occurrence_date = '2026-11-21'`, sid).Scan(&next); err != nil {
		t.Fatal(err)
	}
	d, _ := f.svc.Get(ctx, next)
	if len(d.Assignees) != 2 || len(d.Borrows) != 0 {
		t.Errorf("kemunculan kedua: aktif %d, menunggu %d; mau 2 dan 0", len(d.Assignees), len(d.Borrows))
	}
	if _, status := borrowOf(t, f, next, f.stafKr.ID); status != "approved" {
		t.Errorf("pinjaman kemunculan kedua %s, mau approved", status)
	}
	if notifCount(t, f, f.mgrKr.ID, NotifBorrowRequest, next) != 0 {
		t.Error("kemunculan kedua tidak boleh meminta persetujuan lagi")
	}
}
