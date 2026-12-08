package task

import (
	"context"
	"errors"
	"testing"

	"nvm-internal/internal/testdb"
)

// Revisi 62: Staf pembuat menyetujui task buatannya seperti Manajer (Ready ke Completed, Ready kembali ke On
// Progress dengan catatan), juga bila ia sekaligus PIC. Staf lain dan PIC yang bukan pembuat tetap ditolak menutup
// task, buka kembali Completed tetap hanya Manajer, dan audit mencatat pembuat sebagai pelakunya.
func TestPembuatMenyetujuiTask(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	stafB := Actor{ID: testdb.User(t, f.pool, "staf.b62", "staff", f.marketing, true), Role: RoleStaff, DivisionID: f.marketing}
	move := func(by Actor, id string, to Status, note string) error {
		t.Helper()
		_, err := f.svc.Move(ctx, by, id, f.version(t, id), to, note, nil)
		return err
	}
	ready := func(creator Actor, pic Actor, title string) string {
		t.Helper()
		id, err := f.svc.Create(ctx, creator, CreateInput{Title: title, Urgency: "medium", PICIDs: []int64{pic.ID}})
		if err != nil {
			t.Fatal(err)
		}
		for _, to := range []Status{OnProgress, Ready} {
			if err := move(pic, id, to, ""); err != nil {
				t.Fatalf("PIC ke %s: %v", to, err)
			}
		}
		return id
	}
	audits := func(id string, by Actor) int {
		t.Helper()
		var n int
		if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM audit_logs WHERE entity_id = $1 AND action = 'task_status_changed'
			AND user_id = $2 AND old_value->>'status' = 'ready'`, id, by.ID).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}

	// Dibuat Staf A, PIC Staf C.
	id := ready(f.stafA, f.stafC, "Banner promo")
	for _, tc := range []struct {
		name string
		by   Actor
		to   Status
	}{
		{"Staf lain menutup", stafB, Completed},
		{"Staf lain mengembalikan", stafB, OnProgress},
		{"PIC bukan pembuat menutup", f.stafC, Completed},
	} {
		if err := move(tc.by, id, tc.to, "catatan"); !errors.Is(err, ErrForbidden) {
			t.Fatalf("%s: dapat %v, mau ErrForbidden", tc.name, err)
		}
	}
	can := PermissionsFor(RoleStaff, false, false, true, Ready)
	if len(can.MoveTo) != 2 {
		t.Fatalf("move_to pembuat di Ready: %v", can.MoveTo)
	}

	// Pembuat mengembalikan: catatan wajib, lalu berhasil dan tercatat atas namanya.
	if err := move(f.stafA, id, OnProgress, " "); err == nil || errors.Is(err, ErrForbidden) {
		t.Fatalf("pembuat mengembalikan tanpa catatan: dapat %v, mau galat validasi", err)
	}
	if err := move(f.stafA, id, OnProgress, "Teks CTA salah"); err != nil {
		t.Fatalf("pembuat mengembalikan: %v", err)
	}
	if err := move(f.stafC, id, Ready, ""); err != nil {
		t.Fatal(err)
	}
	if err := move(f.stafA, id, Completed, ""); err != nil {
		t.Fatalf("pembuat menutup: %v", err)
	}
	if n := audits(id, f.stafA); n != 2 {
		t.Fatalf("audit perpindahan dari Ready oleh pembuat: %d, mau 2", n)
	}

	// Completed: pembuat tidak bisa membuka kembali (revisi 58), Manajer tetap bisa.
	if err := move(f.stafA, id, OnProgress, "catatan"); !errors.Is(err, ErrForbidden) {
		t.Fatalf("pembuat membuka kembali: dapat %v, mau ErrForbidden", err)
	}
	if err := move(f.manager, id, OnProgress, ""); err != nil {
		t.Fatalf("Manajer membuka kembali: %v", err)
	}

	// Pembuat sekaligus PIC menutup task-nya sendiri.
	own := ready(f.stafA, f.stafA, "Caption feed")
	if err := move(f.stafA, own, Completed, ""); err != nil {
		t.Fatalf("pembuat sekaligus PIC menutup: %v", err)
	}

	// Manajer tidak berubah: menutup task buatan Staf yang bukan miliknya.
	other := ready(stafB, f.stafC, "Poster acara")
	if err := move(f.manager, other, Completed, ""); err != nil {
		t.Fatalf("Manajer menutup: %v", err)
	}
	if n := audits(other, f.manager); n != 1 {
		t.Fatalf("audit Manajer: %d, mau 1", n)
	}
}
