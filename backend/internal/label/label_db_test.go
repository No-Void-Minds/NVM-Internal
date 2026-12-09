package label

import (
	"context"
	"errors"
	"testing"

	"nvm-internal/internal/access"
	"nvm-internal/internal/apperr"
	"nvm-internal/internal/audit"
	"nvm-internal/internal/testdb"
)

func TestLabelLifecycle(t *testing.T) {
	pool := testdb.Pool(t)
	ctx := context.Background()
	svc := NewService(pool)
	marketing := testdb.Division(t, pool, "Marketing", true)
	lama := testdb.Division(t, pool, "Lama", false)
	actor := audit.Actor{ID: testdb.User(t, pool, "admin.a", "admin", 0, true)}
	// Admin mengelola semua label, termasuk label untuk semua divisi (jawaban 8).
	subj := access.Subject{ID: actor.ID, Role: access.RoleAdmin}

	id, err := svc.Create(ctx, actor, subj, Input{Name: "Konten", Color: "#e6e1d7"})
	if err != nil {
		t.Fatal(err)
	}

	if _, err := svc.Create(ctx, actor, subj, Input{Name: "KONTEN", Color: Palette[1]}); !errors.Is(err, ErrNameTaken) {
		t.Fatalf("nama kembar beda huruf: err %v, mau ErrNameTaken", err)
	}
	var v *apperr.Validation
	if _, err := svc.Create(ctx, actor, subj, Input{Name: "Ads", Color: "#FF0000"}); !errors.As(err, &v) {
		t.Fatalf("warna di luar palet: err %v, mau Validation", err)
	}
	if _, err := svc.Create(ctx, actor, subj, Input{Name: "Ads", Color: Palette[2], DivisionID: &lama}); !errors.As(err, &v) {
		t.Fatalf("divisi nonaktif: err %v, mau Validation", err)
	}

	if err := svc.Update(ctx, actor, subj, id, Input{Name: "Konten", Color: Palette[0], DivisionID: &marketing}); err != nil {
		t.Fatal(err)
	}
	if err := svc.SetActive(ctx, actor, subj, id, false); err != nil {
		t.Fatal(err)
	}

	rows, err := svc.List(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 1 || rows[0].IsActive || rows[0].Color != "#E6E1D7" || !rows[0].DivisionName.Valid {
		t.Fatalf("daftar label tidak sesuai: %+v", rows)
	}

	var actions []string
	r, err := pool.Query(ctx, `SELECT action FROM audit_logs WHERE entity = 'label' ORDER BY id`)
	if err != nil {
		t.Fatal(err)
	}
	for r.Next() {
		var a string
		if err := r.Scan(&a); err != nil {
			t.Fatal(err)
		}
		actions = append(actions, a)
	}
	want := []string{"label_created", "label_updated", "label_deactivated"}
	if len(actions) != len(want) {
		t.Fatalf("audit label %v, mau %v", actions, want)
	}
	for i := range want {
		if actions[i] != want[i] {
			t.Fatalf("audit label %v, mau %v", actions, want)
		}
	}
}

// Revisi 63 O2 (jawaban 8): Manajer hanya mengelola label divisinya; label untuk semua divisi dan label divisi lain
// ditolak, termasuk memindahkan label divisinya ke luar. SPV tidak mengelola label.
func TestLabelPerDivisi(t *testing.T) {
	pool := testdb.Pool(t)
	ctx := context.Background()
	svc := NewService(pool)
	mkt := testdb.Division(t, pool, "Marketing", true)
	cre := testdb.Division(t, pool, "Creative", true)
	mgrID := testdb.User(t, pool, "manajer.a", "manager", mkt, true)
	actor := audit.Actor{ID: mgrID}
	mgr := access.Subject{ID: mgrID, Role: access.RoleManager, Division: &mkt}
	spv := access.Subject{ID: mgrID, Role: access.RoleSPV, Division: &mkt}
	admin := access.Subject{ID: mgrID, Role: access.RoleAdmin}

	own, err := svc.Create(ctx, actor, mgr, Input{Name: "Konten", Color: Palette[0], DivisionID: &mkt})
	if err != nil {
		t.Fatalf("manajer membuat label divisinya: %v", err)
	}
	if _, err := svc.Create(ctx, actor, mgr, Input{Name: "Bersama", Color: Palette[0]}); !errors.Is(err, ErrForbidden) {
		t.Errorf("manajer membuat label semua divisi: %v, mau ErrForbidden", err)
	}
	if _, err := svc.Create(ctx, actor, mgr, Input{Name: "Desain", Color: Palette[0], DivisionID: &cre}); !errors.Is(err, ErrForbidden) {
		t.Errorf("manajer membuat label divisi lain: %v, mau ErrForbidden", err)
	}
	if _, err := svc.Create(ctx, actor, spv, Input{Name: "Spv", Color: Palette[0], DivisionID: &mkt}); !errors.Is(err, ErrForbidden) {
		t.Errorf("SPV membuat label: %v, mau ErrForbidden", err)
	}
	if err := svc.Update(ctx, actor, mgr, own, Input{Name: "Konten", Color: Palette[0], DivisionID: &cre}); !errors.Is(err, ErrForbidden) {
		t.Errorf("manajer memindahkan label ke divisi lain: %v, mau ErrForbidden", err)
	}
	other, err := svc.Create(ctx, actor, admin, Input{Name: "Desain", Color: Palette[1], DivisionID: &cre})
	if err != nil {
		t.Fatal(err)
	}
	if err := svc.SetActive(ctx, actor, mgr, other, false); !errors.Is(err, ErrForbidden) {
		t.Errorf("manajer menonaktifkan label divisi lain: %v, mau ErrForbidden", err)
	}
	if err := svc.SetActive(ctx, actor, mgr, own, false); err != nil {
		t.Errorf("manajer menonaktifkan label divisinya: %v", err)
	}
}
