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

// Revisi 66: label nonaktif dihapus dengan penanda; tetap menempel di task lama dengan nama bertanda, hilang dari
// daftar, dan namanya boleh dipakai lagi.
func TestHapusLabel(t *testing.T) {
	pool := testdb.Pool(t)
	ctx := context.Background()
	svc := NewService(pool)
	mk := testdb.Division(t, pool, "Marketing", true)
	admin := testdb.User(t, pool, "admin.a", "admin", 0, true)
	actor := audit.Actor{ID: admin}
	subj := access.Subject{ID: admin, Role: access.RoleAdmin}

	id, err := svc.Create(ctx, actor, subj, Input{Name: "Promo", Color: Palette[0]})
	if err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO tasks (title, urgency, division_id, requested_by) VALUES ('Poster', 'low', $1, $2)`, mk, admin); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO task_labels (task_id, label_id) VALUES ('T-0001', $1)`, id); err != nil {
		t.Fatal(err)
	}
	var v *apperr.Validation
	if err := svc.Delete(ctx, actor, subj, id, "Promo"); !errors.As(err, &v) {
		t.Fatalf("label aktif: err %v, mau Validation", err)
	}
	if err := svc.SetActive(ctx, actor, subj, id, false); err != nil {
		t.Fatal(err)
	}
	if err := svc.Delete(ctx, actor, access.Subject{ID: admin, Role: access.RoleManager, Service: true}, id, "Promo"); !errors.Is(err, ErrServiceNoDelete) {
		t.Fatalf("akun layanan: err %v, mau ErrServiceNoDelete", err)
	}
	if err := svc.Delete(ctx, actor, subj, id, "promo"); !errors.As(err, &v) {
		t.Fatalf("ketik ulang salah: err %v, mau Validation", err)
	}
	if err := svc.Delete(ctx, actor, subj, id, "Promo"); err != nil {
		t.Fatal(err)
	}
	rows, err := svc.List(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 0 {
		t.Fatalf("label terhapus masih di daftar: %+v", rows)
	}
	var name string
	if err := pool.QueryRow(ctx, `SELECT l.name FROM task_labels tl JOIN labels l ON l.id = tl.label_id WHERE tl.task_id = 'T-0001'`).Scan(&name); err != nil || name != "Promo (dihapus)" {
		t.Fatalf("label di task lama %q (err %v)", name, err)
	}
	if err := svc.SetActive(ctx, actor, subj, id, true); !errors.Is(err, ErrNotFound) {
		t.Fatalf("aktifkan label terhapus: err %v, mau ErrNotFound", err)
	}
	if _, err := svc.Create(ctx, actor, subj, Input{Name: "promo", Color: Palette[1]}); err != nil {
		t.Fatalf("nama label terhapus dipakai lagi: %v", err)
	}
	if _, err := svc.Create(ctx, actor, subj, Input{Name: "Ads (dihapus)", Color: Palette[1]}); !errors.As(err, &v) {
		t.Fatalf("nama bertanda dihapus: err %v, mau Validation", err)
	}
}
