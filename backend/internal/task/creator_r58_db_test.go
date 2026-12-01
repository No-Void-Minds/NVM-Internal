package task

import (
	"context"
	"errors"
	"testing"

	"nvm-internal/internal/testdb"
)

// Revisi 58: pembuat Staf (requested_by) mengubah dan menghapus task buatannya di Requested, On Progress, dan Ready,
// ditolak di Completed; Staf lain (termasuk PIC) ditolak; ubah tidak memindah status; task berulang bisa dihapus
// sambil menghentikan pengulangan, dan pengulangan bisa dihentikan langsung, juga ditolak di Completed.
func TestPembuatSemuaStatus(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	stafB := Actor{ID: testdb.User(t, f.pool, "staf.b58", "staff", f.marketing, true), Role: RoleStaff, DivisionID: f.marketing}
	// Dibuat Staf A dengan PIC Staf C, lalu dipindah ke status tujuan lewat alur biasa.
	newAt := func(st Status, title string) string {
		t.Helper()
		id, err := f.svc.Create(ctx, f.stafA, CreateInput{Title: title, Urgency: "medium", PICIDs: []int64{f.stafC.ID}})
		if err != nil {
			t.Fatal(err)
		}
		steps := map[Status][]struct {
			by Actor
			to Status
		}{
			OnProgress: {{f.stafC, OnProgress}},
			Ready:      {{f.stafC, OnProgress}, {f.stafC, Ready}},
			Completed:  {{f.stafC, OnProgress}, {f.stafC, Ready}, {f.manager, Completed}},
		}
		for _, s := range steps[st] {
			if _, err := f.svc.Move(ctx, s.by, id, f.version(t, id), s.to, "", nil); err != nil {
				t.Fatalf("pindah ke %s: %v", s.to, err)
			}
		}
		return id
	}
	status := func(id string) Status {
		t.Helper()
		d, err := f.svc.Get(ctx, id)
		if err != nil {
			t.Fatal(err)
		}
		return Status(d.Task.Status)
	}
	update := func(by Actor, id, title string) error {
		_, err := f.svc.Update(ctx, by, id, UpdateInput{Title: title, Urgency: "high", PICIDs: []int64{f.stafC.ID}, Version: f.version(t, id)})
		return err
	}

	for _, st := range []Status{Requested, OnProgress, Ready} {
		id := newAt(st, "Ubah di "+string(st))
		// Staf lain: PIC (C) dan bukan siapa-siapa (B) ditolak 403.
		for _, other := range []Actor{f.stafC, stafB} {
			if err := update(other, id, "Bukan pembuat"); !errors.Is(err, ErrForbidden) {
				t.Fatalf("%s: Staf %d bukan pembuat mengubah, dapat %v", st, other.ID, err)
			}
			if err := f.svc.Delete(ctx, other, id, f.version(t, id)); !errors.Is(err, ErrForbidden) {
				t.Fatalf("%s: Staf %d bukan pembuat menghapus, dapat %v", st, other.ID, err)
			}
		}
		// Pembuat mengubah: judul berubah, status tidak.
		if err := update(f.stafA, id, "Diubah pembuat"); err != nil {
			t.Fatalf("%s: pembuat mengubah: %v", st, err)
		}
		if got := status(id); got != st {
			t.Fatalf("%s: status berubah menjadi %s lewat ubah", st, got)
		}
		// Pembuat menghapus: hilang dari daftar, tercatat di audit log.
		if err := f.svc.Delete(ctx, f.stafA, id, f.version(t, id)); err != nil {
			t.Fatalf("%s: pembuat menghapus: %v", st, err)
		}
		if _, err := f.svc.Get(ctx, id); !errors.Is(err, ErrNotFound) {
			t.Fatalf("%s: task terhapus masih terbaca: %v", st, err)
		}
		var n int
		if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM audit_logs WHERE entity_id = $1 AND action = 'task_deleted' AND user_id = $2`, id, f.stafA.ID).Scan(&n); err != nil || n != 1 {
			t.Fatalf("%s: audit hapus oleh pembuat %d baris (err %v)", st, n, err)
		}
	}

	// Completed: pembuat ditolak ubah dan hapus; Manajer tetap boleh.
	done := newAt(Completed, "Sudah selesai")
	if err := update(f.stafA, done, "Diubah sesudah selesai"); !errors.Is(err, ErrForbidden) {
		t.Fatalf("Completed: pembuat mengubah, dapat %v", err)
	}
	if err := f.svc.Delete(ctx, f.stafA, done, f.version(t, done)); !errors.Is(err, ErrForbidden) {
		t.Fatalf("Completed: pembuat menghapus, dapat %v", err)
	}
	if err := update(f.manager, done, "Diubah Manajer"); err != nil {
		t.Fatalf("Completed: Manajer mengubah: %v", err)
	}

	// Task berulang buatan Staf A: Staf lain tidak boleh stop_series; pembuat menghapus sambil menghentikan seri.
	daily := CreateInput{Title: "Laporan harian", Urgency: "medium", PICIDs: []int64{f.stafC.ID}, Schedule: &ScheduleInput{Freq: FreqDaily}}
	rec, err := f.svc.Create(ctx, f.stafA, daily)
	if err != nil {
		t.Fatal(err)
	}
	d, err := f.svc.Get(ctx, rec)
	if err != nil || !d.Task.SeriesID.Valid {
		t.Fatalf("task berulang tidak terbentuk: %v", err)
	}
	sid := d.Task.SeriesID.Int64
	if err := f.svc.DeleteAndStopSeries(ctx, f.stafC, rec, f.version(t, rec)); !errors.Is(err, ErrForbidden) {
		t.Fatalf("PIC bukan pembuat memakai stop_series: %v", err)
	}
	if err := f.svc.StopSeries(ctx, stafB, rec); !errors.Is(err, ErrForbidden) {
		t.Fatalf("Staf lain menghentikan pengulangan: %v", err)
	}
	if err := f.svc.DeleteAndStopSeries(ctx, f.stafA, rec, f.version(t, rec)); err != nil {
		t.Fatalf("pembuat hapus dan hentikan pengulangan: %v", err)
	}
	if seriesActive(t, f, sid) {
		t.Fatal("seri masih aktif sesudah pembuat menghapus dengan stop_series")
	}
	var n int
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM audit_logs WHERE entity_id = $1 AND action IN ('task_deleted', 'series_stopped')`, rec).Scan(&n); err != nil || n != 2 {
		t.Fatalf("audit hapus dan henti seri oleh pembuat: %d baris (err %v), mau 2", n, err)
	}

	// Hentikan pengulangan langsung (form ubah) oleh pembuat; di task berulang yang sudah Completed ditolak.
	rec2, err := f.svc.Create(ctx, f.stafA, CreateInput{Title: "Rekap mingguan", Urgency: "low", PICIDs: []int64{f.stafC.ID}, Schedule: &ScheduleInput{Freq: FreqWeekly, Weekdays: []int{1}}})
	if err != nil {
		t.Fatal(err)
	}
	for _, s := range []struct {
		by Actor
		to Status
	}{{f.stafC, OnProgress}, {f.stafC, Ready}, {f.manager, Completed}} {
		if _, err := f.svc.Move(ctx, s.by, rec2, f.version(t, rec2), s.to, "", nil); err != nil {
			t.Fatal(err)
		}
	}
	if err := f.svc.StopSeries(ctx, f.stafA, rec2); !errors.Is(err, ErrForbidden) {
		t.Fatalf("pembuat menghentikan pengulangan task Completed: %v", err)
	}
	rec3, err := f.svc.Create(ctx, f.stafA, CreateInput{Title: "Rekap bulanan", Urgency: "low", PICIDs: []int64{f.stafC.ID}, Schedule: &ScheduleInput{Freq: FreqWeekly, Weekdays: []int{2}}})
	if err != nil {
		t.Fatal(err)
	}
	if err := f.svc.StopSeries(ctx, f.stafA, rec3); err != nil {
		t.Fatalf("pembuat menghentikan pengulangan: %v", err)
	}
}
