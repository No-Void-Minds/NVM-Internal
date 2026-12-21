package task

import (
	"context"
	"errors"
	"testing"

	"nvm-internal/internal/apperr"
	"nvm-internal/internal/testdb"
)

// o2 menambah akun lintas divisi ke fixture: Staf dan Manajer Creative, SPV Marketing, Admin (pusat), dan akun layanan.
// Peran dasar mengikuti httpapi.taskRole: Admin, Direksi, dan SPV memakai RoleManager, akun layanan RoleAdmin (revisi 68).
type o2 struct {
	fixture
	stafKr, mgrKr, spv, pusat, ai Actor
}

func setupO2(t *testing.T) o2 {
	t.Helper()
	f := o2{fixture: setup(t)}
	p := f.pool
	f.stafKr = Actor{ID: testdb.User(t, p, "staf.kr", "staff", f.creative, true), Role: RoleStaff, DivisionID: f.creative}
	f.mgrKr = Actor{ID: testdb.User(t, p, "manajer.kr", "manager", f.creative, true), Role: RoleManager, DivisionID: f.creative}
	f.spv = Actor{ID: testdb.User(t, p, "spv.m", "spv", f.marketing, true), Role: RoleManager, DivisionID: f.marketing}
	// pusat: Admin manusia, memimpin semua divisi (revisi 73; dulu peran Direksi).
	f.pusat = Actor{ID: testdb.User(t, p, "admin.pusat", "admin", 0, true), Role: RoleManager}
	aiID := testdb.User(t, p, "cocom", "manager", f.marketing, true)
	f.exec(t, `UPDATE users SET is_service = true WHERE id = $1`, aiID)
	f.ai = Actor{ID: aiID, Role: RoleAdmin}
	return f
}

func isInvalid(err error) bool {
	var v *apperr.Validation
	return errors.As(err, &v)
}

// Divisi task ditetapkan saat dibuat: divisi pembuat, atau pilihan Admin dan akun layanan.
func TestO2DivisiTaskSaatDibuat(t *testing.T) {
	f := setupO2(t)
	ctx := context.Background()
	in := CreateInput{Title: "Poster", Urgency: "low", PICIDs: []int64{f.stafKr.ID}}

	if _, err := f.svc.Create(ctx, f.pusat, in); !isInvalid(err) {
		t.Errorf("Admin tanpa pilihan divisi: %v, mau Validation", err)
	}
	in.DivisionID = f.creative
	id, err := f.svc.Create(ctx, f.pusat, in)
	if err != nil {
		t.Fatalf("Admin membuat task Creative: %v", err)
	}
	if d, _ := f.svc.Get(ctx, id); d.Task.DivisionID != f.creative {
		t.Errorf("divisi task Admin %d, mau Creative", d.Task.DivisionID)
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

// Akun layanan tidak bisa jadi PIC baru (revisi 68). PIC lama dari divisi lain atau akun layanan (data sebelumnya)
// tidak membuat task gagal disimpan. PIC baru dari divisi lain diuji di borrow_db_test.go.
func TestO2PICSatuDivisi(t *testing.T) {
	f := setupO2(t)
	ctx := context.Background()

	if _, err := f.svc.Create(ctx, f.manager, CreateInput{Title: "X", Urgency: "low", PICIDs: []int64{f.stafA.ID, f.ai.ID}}); !errors.Is(err, errServicePIC) {
		t.Errorf("PIC akun AI: %v, mau errServicePIC", err)
	}
	id, err := f.svc.Create(ctx, f.manager, CreateInput{Title: "X", Urgency: "low", PICIDs: []int64{f.stafA.ID}})
	if err != nil {
		t.Fatalf("PIC Marketing: %v", err)
	}

	// PIC lama Creative dan akun AI dipasang lewat SQL, seperti data produksi sebelum migrasi 000033 dan revisi 68.
	f.exec(t, `INSERT INTO task_assignees (task_id, user_id, assigned_by) VALUES ($1, $2, $3), ($1, $4, $3)`, id, f.stafKr.ID, f.manager.ID, f.ai.ID)
	d, _ := f.svc.Get(ctx, id)
	other := map[int64]bool{}
	for _, a := range d.Assignees {
		other[a.ID] = a.OtherDivision
	}
	if !other[f.stafKr.ID] || other[f.stafA.ID] {
		t.Errorf("tanda beda divisi %v, mau staf.kr bertanda dan staf.a tidak", other)
	}
	v, err := f.svc.Update(ctx, f.manager, id, UpdateInput{
		Version: f.version(t, id), Title: "X diubah", Urgency: "low", PICIDs: []int64{f.stafA.ID, f.ai.ID, f.stafKr.ID},
	})
	if err != nil {
		t.Fatalf("simpan task dengan PIC lama: %v", err)
	}
	if _, err := f.svc.Update(ctx, f.manager, id, UpdateInput{
		Version: v, Title: "X", Urgency: "low", PICIDs: []int64{f.stafA.ID, f.stafKr.ID, f.ai.ID},
	}); err != nil {
		t.Errorf("simpan ulang tanpa PIC baru: %v", err)
	}
	if _, err := f.svc.AddSubtask(ctx, f.manager, id, SubtaskFields{Title: "Rangkum", PICID: f.ai.ID}); !errors.Is(err, errServicePIC) {
		t.Errorf("penerima sub task akun AI: %v, mau errServicePIC", err)
	}
}

// Persetujuan Ready: Manajer dan SPV divisi task serta Admin; Manajer divisi lain tidak.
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
		{"Admin", f.pusat, true},
		{"akun AI", f.ai, false},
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
	id, err := f.svc.Create(ctx, f.pusat, in)
	if err != nil {
		t.Fatal(err)
	}
	var div int64
	if err := f.pool.QueryRow(ctx, `SELECT s.division_id FROM task_series s JOIN tasks t ON t.series_id = s.id
		WHERE t.id = $1`, id).Scan(&div); err != nil || div != f.creative {
		t.Errorf("divisi seri %d err %v, mau Creative", div, err)
	}
}

// Revisi 73 jawaban b: task Direksi hanya ke Manajer (langsung aktif, tanpa pinjaman); Manajer PIC memindah status
// seperti Staf, dan Ready ke Completed disetujui Direksi sebagai pemimpin divisi task. Direksi tidak membuat task
// di divisi lain.
func TestTaskDireksi(t *testing.T) {
	f := setupO2(t)
	ctx := context.Background()
	dir := testdb.DireksiDivision(t, f.pool)
	boss := Actor{ID: testdb.User(t, f.pool, "direksi.b", "direksi", 0, true), Role: RoleManager, DivisionID: dir}

	in := CreateInput{Title: "Rencana kuartal", Urgency: "low", PICIDs: []int64{f.stafA.ID}}
	if _, err := f.svc.Create(ctx, boss, in); !errors.Is(err, errDireksiPIC) {
		t.Errorf("task Direksi ke Staf: %v, mau errDireksiPIC", err)
	}
	in.DivisionID = f.creative
	in.PICIDs = []int64{f.mgrKr.ID}
	if _, err := f.svc.Create(ctx, boss, in); !isInvalid(err) {
		t.Errorf("Direksi membuat task Creative: %v, mau Validation", err)
	}
	in.DivisionID = 0
	// Revisi 78 poin 7: Manajer Creative baru boleh jadi PIC setelah Creative masuk daftar lihat divisi direksi.
	if _, err := f.svc.Create(ctx, boss, in); !errors.Is(err, errDireksiPICDivision) {
		t.Errorf("task Direksi ke Manajer di luar daftar: %v, mau errDireksiPICDivision", err)
	}
	testdb.DireksiSees(t, f.pool, dir, f.creative)
	id, err := f.svc.Create(ctx, boss, in)
	if err != nil {
		t.Fatalf("task Direksi ke Manajer Creative: %v", err)
	}
	d, _ := f.svc.Get(ctx, id)
	if d.Task.DivisionID != dir || len(d.Borrows) != 0 || len(d.Assignees) != 1 || d.Assignees[0].ID != f.mgrKr.ID {
		t.Fatalf("task Direksi: divisi %d, pinjaman %v, PIC %v", d.Task.DivisionID, d.Borrows, d.Assignees)
	}
	for _, to := range []Status{OnProgress, Ready} {
		if _, err := f.svc.Move(ctx, f.mgrKr, id, f.version(t, id), to, "", nil); err != nil {
			t.Fatalf("Manajer PIC ke %s: %v", to, err)
		}
	}
	if _, err := f.svc.Move(ctx, f.mgrKr, id, f.version(t, id), Completed, "", nil); !errors.Is(err, ErrForbidden) {
		t.Errorf("Manajer PIC menyetujui sendiri: %v, mau ErrForbidden", err)
	}
	// Sekretaris di divisi direksi yang sama ikut menyetujui Ready ke Completed (revisi 78 poin 7).
	sek := Actor{ID: testdb.User(t, f.pool, "sek.b", "sekretaris", dir, true), Role: RoleManager, DivisionID: dir}
	if _, err := f.svc.Move(ctx, sek, id, f.version(t, id), Completed, "", nil); err != nil {
		t.Errorf("Sekretaris menyetujui: %v", err)
	}
}
