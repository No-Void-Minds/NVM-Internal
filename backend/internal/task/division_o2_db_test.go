package task

import (
	"context"
	"errors"
	"testing"

	"nvm-internal/internal/apperr"
	"nvm-internal/internal/testdb"
)

// o2 menambah akun lintas divisi ke fixture: Staf dan Manajer Creative, SPV Marketing, Direksi, dan akun layanan.
// Peran dasar mengikuti httpapi.taskRole: Direksi, SPV, dan akun layanan memakai RoleManager.
type o2 struct {
	fixture
	stafKr, mgrKr, spv, direksi, ai Actor
}

func setupO2(t *testing.T) o2 {
	t.Helper()
	f := o2{fixture: setup(t)}
	p := f.pool
	f.stafKr = Actor{ID: testdb.User(t, p, "staf.kr", "staff", f.creative, true), Role: RoleStaff, DivisionID: f.creative}
	f.mgrKr = Actor{ID: testdb.User(t, p, "manajer.kr", "manager", f.creative, true), Role: RoleManager, DivisionID: f.creative}
	f.spv = Actor{ID: testdb.User(t, p, "spv.m", "spv", f.marketing, true), Role: RoleManager, DivisionID: f.marketing}
	f.direksi = Actor{ID: testdb.User(t, p, "direksi.a", "direksi", 0, true), Role: RoleManager}
	aiID := testdb.User(t, p, "cocom", "manager", f.marketing, true)
	f.exec(t, `UPDATE users SET is_service = true, division_id = NULL WHERE id = $1`, aiID)
	f.ai = Actor{ID: aiID, Role: RoleManager}
	return f
}

func isInvalid(err error) bool {
	var v *apperr.Validation
	return errors.As(err, &v)
}

// Divisi task ditetapkan saat dibuat: divisi pembuat, atau pilihan Direksi dan akun layanan.
func TestO2DivisiTaskSaatDibuat(t *testing.T) {
	f := setupO2(t)
	ctx := context.Background()
	in := CreateInput{Title: "Poster", Urgency: "low", PICIDs: []int64{f.stafKr.ID}}

	if _, err := f.svc.Create(ctx, f.direksi, in); !isInvalid(err) {
		t.Errorf("Direksi tanpa pilihan divisi: %v, mau Validation", err)
	}
	in.DivisionID = f.creative
	id, err := f.svc.Create(ctx, f.direksi, in)
	if err != nil {
		t.Fatalf("Direksi membuat task Creative: %v", err)
	}
	if d, _ := f.svc.Get(ctx, id); d.Task.DivisionID != f.creative {
		t.Errorf("divisi task Direksi %d, mau Creative", d.Task.DivisionID)
	}
	if _, err := f.svc.Create(ctx, f.stafA, in); !isInvalid(err) {
		t.Errorf("Staf Marketing memilih divisi Creative: %v, mau Validation", err)
	}
	in.DivisionID = f.marketing
	in.PICIDs = []int64{f.stafA.ID}
	if _, err := f.svc.Create(ctx, f.stafA, in); err != nil {
		t.Errorf("Staf mengirim divisinya sendiri: %v", err)
	}
}

// PIC dan penerima sub task baru harus satu divisi dengan task; akun layanan boleh di divisi mana pun.
// PIC lama dari divisi lain (data sebelum O2) tidak membuat task gagal disimpan dan ditandai OtherDivision.
func TestO2PICSatuDivisi(t *testing.T) {
	f := setupO2(t)
	ctx := context.Background()

	if _, err := f.svc.Create(ctx, f.manager, CreateInput{Title: "X", Urgency: "low", PICIDs: []int64{f.stafKr.ID}}); !errors.Is(err, errOtherDivision) {
		t.Errorf("Manajer Marketing memasang PIC Creative: %v, mau errOtherDivision", err)
	}
	id, err := f.svc.Create(ctx, f.manager, CreateInput{Title: "X", Urgency: "low", PICIDs: []int64{f.stafA.ID, f.ai.ID}})
	if err != nil {
		t.Fatalf("PIC Marketing dan akun AI: %v", err)
	}

	// PIC lama Creative dipasang lewat SQL, seperti data produksi sebelum migrasi 000033.
	f.exec(t, `INSERT INTO task_assignees (task_id, user_id, assigned_by) VALUES ($1, $2, $3)`, id, f.stafKr.ID, f.manager.ID)
	d, _ := f.svc.Get(ctx, id)
	other := map[int64]bool{}
	for _, a := range d.Assignees {
		other[a.ID] = a.OtherDivision
	}
	if !other[f.stafKr.ID] || other[f.stafA.ID] || other[f.ai.ID] {
		t.Errorf("tanda beda divisi %v, mau hanya staf.kr", other)
	}
	v, err := f.svc.Update(ctx, f.manager, id, UpdateInput{
		Version: f.version(t, id), Title: "X diubah", Urgency: "low", PICIDs: []int64{f.stafA.ID, f.ai.ID, f.stafKr.ID},
	})
	if err != nil {
		t.Fatalf("simpan task dengan PIC lama beda divisi: %v", err)
	}
	if _, err := f.svc.Update(ctx, f.manager, id, UpdateInput{
		Version: v, Title: "X", Urgency: "low", PICIDs: []int64{f.stafA.ID, f.stafKr.ID, f.mgrKr.ID},
	}); !errors.Is(err, errOtherDivision) {
		t.Errorf("menambah PIC baru dari Creative: %v, mau errOtherDivision", err)
	}

	if _, err := f.svc.AddSubtask(ctx, f.manager, id, SubtaskFields{Title: "Desain", PICID: f.stafKr.ID}); !errors.Is(err, errOtherDivision) {
		t.Errorf("penerima sub task dari Creative: %v, mau errOtherDivision", err)
	}
	if _, err := f.svc.AddSubtask(ctx, f.manager, id, SubtaskFields{Title: "Rangkum", PICID: f.ai.ID}); err != nil {
		t.Errorf("penerima sub task akun AI: %v", err)
	}
}

// Persetujuan Ready: Manajer dan SPV divisi task serta Direksi; Manajer divisi lain tidak.
func TestO2PersetujuanPerDivisi(t *testing.T) {
	f := setupO2(t)
	ctx := context.Background()
	ready := func() string {
		id := f.newTask(t, f.stafA.ID)
		for _, to := range []Status{OnProgress, Ready} {
			if _, err := f.svc.Move(ctx, f.stafA, id, f.version(t, id), to, "", nil); err != nil {
				t.Fatal(err)
			}
		}
		return id
	}
	for _, c := range []struct {
		name  string
		actor Actor
		ok    bool
	}{
		{"Manajer Creative", f.mgrKr, false},
		{"Staf Creative", f.stafKr, false},
		{"SPV Marketing", f.spv, true},
		{"Direksi", f.direksi, true},
		{"akun AI", f.ai, true},
	} {
		id := ready()
		_, err := f.svc.Move(ctx, c.actor, id, f.version(t, id), Completed, "", nil)
		if c.ok && err != nil {
			t.Errorf("%s menyetujui: %v", c.name, err)
		}
		if !c.ok && !errors.Is(err, ErrForbidden) {
			t.Errorf("%s menyetujui: %v, mau ErrForbidden", c.name, err)
		}
	}
}

// Hak pembuat hilang bila pembuat pindah divisi (jawaban 4).
func TestO2PembuatPindahDivisi(t *testing.T) {
	f := setupO2(t)
	ctx := context.Background()
	id, err := f.svc.Create(ctx, f.stafA, CreateInput{Title: "Banner", Urgency: "low", PICIDs: []int64{f.stafC.ID}})
	if err != nil {
		t.Fatal(err)
	}
	f.exec(t, `UPDATE users SET division_id = $1 WHERE id = $2`, f.creative, f.stafA.ID)
	moved := f.stafA
	moved.DivisionID = f.creative
	if _, err := f.svc.Update(ctx, moved, id, UpdateInput{
		Version: f.version(t, id), Title: "Banner baru", Urgency: "low", PICIDs: []int64{f.stafC.ID},
	}); !errors.Is(err, ErrForbidden) {
		t.Errorf("pembuat yang pindah divisi mengubah task: %v, mau ErrForbidden", err)
	}
	if err := f.svc.Delete(ctx, moved, id, f.version(t, id)); !errors.Is(err, ErrForbidden) {
		t.Errorf("pembuat yang pindah divisi menghapus task: %v, mau ErrForbidden", err)
	}
}

// Label: hanya label divisi task atau label semua divisi yang bisa dipasang saat membuat task.
func TestO2LabelSaatDibuat(t *testing.T) {
	f := setupO2(t)
	ctx := context.Background()
	kr := f.label(t, "Desain", &f.creative, true)
	in := CreateInput{Title: "X", Urgency: "low", PICIDs: []int64{f.stafA.ID}, LabelIDs: []int64{kr}}
	if _, err := f.svc.Create(ctx, f.manager, in); !isInvalid(err) {
		t.Errorf("label Creative di task Marketing: %v, mau Validation", err)
	}
}

// Seri berulang menyimpan divisi task asalnya, dan kemunculan baru memakai divisi itu.
func TestO2DivisiSeri(t *testing.T) {
	f := setupO2(t)
	ctx := context.Background()
	in := CreateInput{Title: "Rekap", Urgency: "low", PICIDs: []int64{f.stafKr.ID}, DivisionID: f.creative,
		Schedule: &ScheduleInput{Freq: FreqDaily}}
	id, err := f.svc.Create(ctx, f.direksi, in)
	if err != nil {
		t.Fatal(err)
	}
	var div int64
	if err := f.pool.QueryRow(ctx, `SELECT s.division_id FROM task_series s JOIN tasks t ON t.series_id = s.id
		WHERE t.id = $1`, id).Scan(&div); err != nil || div != f.creative {
		t.Errorf("divisi seri %d err %v, mau Creative", div, err)
	}
}
