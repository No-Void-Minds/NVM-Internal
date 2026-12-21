package account

import (
	"context"
	"errors"
	"strconv"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"

	"nvm-internal/internal/access"
	"nvm-internal/internal/testdb"
)

type fixture struct {
	pool      *pgxpool.Pool
	svc       *Service
	marketing int64
	admin     int64
}

func setup(t *testing.T) fixture {
	t.Helper()
	pool := testdb.Pool(t)
	marketing := testdb.Division(t, pool, "Marketing", true)
	admin := testdb.User(t, pool, "admin.a", "admin", marketing, true)
	return fixture{pool: pool, svc: NewService(pool), marketing: marketing, admin: admin}
}

func (f fixture) actor() Actor { return Actor{ID: f.admin, Role: access.RoleAdmin} }

func scalar[T any](t *testing.T, pool *pgxpool.Pool, sql string, args ...any) T {
	t.Helper()
	var v T
	if err := pool.QueryRow(context.Background(), sql, args...).Scan(&v); err != nil {
		t.Fatal(err)
	}
	return v
}

func TestCreateUserAndUsernameCaseInsensitive(t *testing.T) {
	f := setup(t)
	ctx := context.Background()

	id, err := f.svc.Create(ctx, f.actor(), CreateInput{
		Name: "Staf A", Username: "staf.a", Role: access.RoleStaff, Division: &f.marketing, Password: "sementara123",
	})
	if err != nil {
		t.Fatal(err)
	}
	if !scalar[bool](t, f.pool, `SELECT must_change_password FROM users WHERE id = $1`, id) {
		t.Fatal("akun baru wajib ganti password saat login pertama")
	}

	_, err = f.svc.Create(ctx, f.actor(), CreateInput{
		Name: "Staf A Lagi", Username: "STAF.A", Role: access.RoleStaff, Division: &f.marketing, Password: "sementara123",
	})
	if !errors.Is(err, ErrUsernameTaken) {
		t.Fatalf("username kembar beda huruf: err %v, mau ErrUsernameTaken", err)
	}

	n := scalar[int](t, f.pool, `SELECT count(*) FROM audit_logs WHERE action = 'user_created' AND user_id = $1 AND entity_id = $2`, f.admin, "2")
	if n != 1 {
		t.Fatalf("user_created dengan pelaku admin dan sasaran akun baru tercatat %d kali, mau 1", n)
	}
}

func TestCreateRejectsInvalidInput(t *testing.T) {
	f := setup(t)
	inactive := testdb.Division(t, f.pool, "Lama", false)
	cases := map[string]CreateInput{
		"username berspasi": {Name: "X", Username: "staf a", Role: access.RoleStaff, Division: &f.marketing, Password: "sementara123"},
		"password pendek":   {Name: "X", Username: "staf.x", Role: access.RoleStaff, Division: &f.marketing, Password: "abcde"},
		"peran asing":       {Name: "X", Username: "staf.x", Role: "owner", Division: &f.marketing, Password: "sementara123"},
		"divisi nonaktif":   {Name: "X", Username: "staf.x", Role: access.RoleStaff, Division: &inactive, Password: "sementara123"},
	}
	for name, in := range cases {
		_, err := f.svc.Create(context.Background(), f.actor(), in)
		var ve *ValidationError
		if !errors.As(err, &ve) {
			t.Errorf("%s: err %v, mau ValidationError", name, err)
		}
	}
}

func TestCannotDeactivateSelf(t *testing.T) {
	f := setup(t)
	err := f.svc.SetActive(context.Background(), f.actor(), f.admin, false)
	if !errors.Is(err, ErrSelf) {
		t.Fatalf("err %v, mau ErrSelf", err)
	}
}

// Revisi 79: minimal satu Admin manusia aktif (revisi 63 menghitung Direksi juga). Direksi tidak lagi dihitung.
func TestLastKeeperProtected(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	a2 := testdb.User(t, f.pool, "admin.b", "admin", 0, true)
	d1 := testdb.User(t, f.pool, "direksi.a", "direksi", 0, true)
	direksi := Actor{ID: d1, Role: access.RoleDireksi}

	// Dua Admin aktif: menonaktifkan salah satunya boleh.
	if err := f.svc.SetActive(ctx, direksi, a2, false); err != nil {
		t.Fatalf("menonaktifkan Admin dari dua: %v", err)
	}
	// Tinggal satu Admin: menonaktifkan, menurunkan, atau menjadikannya akun layanan ditolak, juga oleh Direksi.
	if err := f.svc.SetActive(ctx, direksi, f.admin, false); !errors.Is(err, ErrLastKeeper) {
		t.Fatalf("menonaktifkan Admin terakhir: err %v, mau ErrLastKeeper", err)
	}
	_, err := f.svc.Update(ctx, direksi, f.admin, UpdateInput{Name: "Admin A", Role: access.RoleManager, Division: &f.marketing})
	if !errors.Is(err, ErrLastKeeper) {
		t.Fatalf("menurunkan Admin terakhir: err %v, mau ErrLastKeeper", err)
	}
	// Direksi bukan penjaga lagi: Direksi aktif terakhir boleh dinonaktifkan Admin.
	if err := f.svc.SetActive(ctx, f.actor(), d1, false); err != nil {
		t.Fatalf("menonaktifkan Direksi terakhir oleh Admin: %v", err)
	}
	// Mengaktifkan Admin kedua membuka lagi jalan menurunkan Admin pertama.
	if err := f.svc.SetActive(ctx, f.actor(), a2, true); err != nil {
		t.Fatal(err)
	}
	if _, err := f.svc.Update(ctx, Actor{ID: a2, Role: access.RoleAdmin}, f.admin,
		UpdateInput{Name: "Admin A", Role: access.RoleManager, Division: &f.marketing}); err != nil {
		t.Fatalf("menurunkan Admin saat ada Admin lain: %v", err)
	}
}

// Revisi 79: Admin manusia mengelola Direksi, Sekretaris, dan Admin lain, tetapi tidak akunnya sendiri; audit
// mencatat Admin sebagai pelaku. Sekretaris tetap tidak mengelola Admin.
func TestAdminKelolaSemuaAkun(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	dir := testdb.DireksiDivision(t, f.pool)
	d := testdb.User(t, f.pool, "direksi.k", "direksi", dir, true)
	sek := testdb.User(t, f.pool, "sekretaris.k", "sekretaris", dir, true)
	a2 := testdb.User(t, f.pool, "admin.k", "admin", 0, true)
	admin := f.actor()

	// Buat Direksi baru dan Admin baru.
	nd, err := f.svc.Create(ctx, admin, CreateInput{Name: "Direksi Baru", Username: "direksi.baru",
		Role: access.RoleDireksi, Division: &dir, Password: "sementara123"})
	if err != nil {
		t.Fatalf("Admin membuat Direksi: %v", err)
	}
	if _, err := f.svc.Create(ctx, admin, CreateInput{Name: "Admin Baru", Username: "admin.baru",
		Role: access.RoleAdmin, Password: "sementara123"}); err != nil {
		t.Fatalf("Admin membuat Admin: %v", err)
	}
	// Direksi tetap wajib di divisi direksi, juga saat dibuat Admin.
	if _, err := f.svc.Create(ctx, admin, CreateInput{Name: "Direksi Salah", Username: "direksi.salah",
		Role: access.RoleDireksi, Division: &f.marketing, Password: "sementara123"}); err == nil {
		t.Fatal("Admin menaruh Direksi di divisi biasa")
	}
	// Ganti peran Direksi ke Sekretaris dan Sekretaris ke Manajer (divisi biasa).
	if _, err := f.svc.Update(ctx, admin, d, UpdateInput{Name: "Direksi K", Role: access.RoleSekretaris, Division: &dir}); err != nil {
		t.Fatalf("Admin mengganti peran Direksi: %v", err)
	}
	if _, err := f.svc.Update(ctx, admin, sek, UpdateInput{Name: "Sekretaris K", Role: access.RoleManager, Division: &f.marketing}); err != nil {
		t.Fatalf("Admin mengganti peran dan divisi Sekretaris: %v", err)
	}
	// Reset password, cabut sesi, nonaktif, dan hapus akun Direksi dan Admin lain.
	for _, id := range []int64{nd, a2} {
		if err := f.svc.ResetPassword(ctx, admin, id, "sementara456"); err != nil {
			t.Fatalf("reset password %d: %v", id, err)
		}
		if err := f.svc.RevokeSessions(ctx, admin, id); err != nil {
			t.Fatalf("cabut sesi %d: %v", id, err)
		}
		if err := f.svc.SetActive(ctx, admin, id, false); err != nil {
			t.Fatalf("nonaktif %d: %v", id, err)
		}
		username := scalar[string](t, f.pool, `SELECT username FROM users WHERE id = $1`, id)
		if err := f.svc.Delete(ctx, admin, id, username); err != nil {
			t.Fatalf("hapus %d: %v", id, err)
		}
	}
	// Audit mencatat Admin sebagai pelaku untuk aksi terhadap Direksi.
	if n := scalar[int](t, f.pool, `SELECT count(*)::int FROM audit_logs WHERE user_id = $1 AND entity_id = $2
		AND action IN ('user_created', 'user_deactivated', 'user_deleted')`, f.admin, strconv.FormatInt(nd, 10)); n != 3 {
		t.Fatalf("audit aksi Admin terhadap Direksi: %d, mau 3", n)
	}

	// Akun sendiri: nonaktif, turun peran, dan hapus ditolak.
	if err := f.svc.SetActive(ctx, admin, f.admin, false); !errors.Is(err, ErrSelf) {
		t.Fatalf("Admin menonaktifkan dirinya: %v", err)
	}
	if _, err := f.svc.Update(ctx, admin, f.admin, UpdateInput{Name: "Admin A", Role: access.RoleStaff, Division: &f.marketing}); !errors.Is(err, ErrSelf) {
		t.Fatalf("Admin menurunkan dirinya: %v", err)
	}
	if err := f.svc.Delete(ctx, admin, f.admin, "admin.a"); !errors.Is(err, ErrSelf) {
		t.Fatalf("Admin menghapus dirinya: %v", err)
	}

	// Sekretaris tetap tidak mengelola Admin; Direksi tetap boleh (aturan level revisi 63).
	sek2 := testdb.User(t, f.pool, "sekretaris.l", "sekretaris", dir, true)
	if err := f.svc.SetActive(ctx, Actor{ID: sek2, Role: access.RoleSekretaris, Division: &dir}, f.admin, false); !errors.Is(err, ErrNotManageable) {
		t.Fatalf("Sekretaris menonaktifkan Admin: %v, mau ErrNotManageable", err)
	}
	if err := f.svc.ResetPassword(ctx, Actor{ID: sek2, Role: access.RoleSekretaris, Division: &dir}, f.admin, "sementara789"); !errors.Is(err, ErrNotManageable) {
		t.Fatalf("Sekretaris reset password Admin: %v, mau ErrNotManageable", err)
	}
}

func TestDeactivateEndsSessionsAndActivateRestores(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	staf := testdb.User(t, f.pool, "staf.b", "staff", f.marketing, true)
	before := scalar[int32](t, f.pool, `SELECT token_version FROM users WHERE id = $1`, staf)

	if err := f.svc.SetActive(ctx, f.actor(), staf, false); err != nil {
		t.Fatal(err)
	}
	after := scalar[int32](t, f.pool, `SELECT token_version FROM users WHERE id = $1`, staf)
	if after <= before {
		t.Fatal("menonaktifkan akun harus menaikkan token_version supaya sesinya berakhir")
	}
	if err := f.svc.SetActive(ctx, f.actor(), staf, true); err != nil {
		t.Fatal(err)
	}
	if !scalar[bool](t, f.pool, `SELECT is_active FROM users WHERE id = $1`, staf) {
		t.Fatal("akun harus aktif lagi")
	}
}

func TestResetPasswordUnlocksAndForcesChange(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	staf := testdb.User(t, f.pool, "staf.c", "staff", f.marketing, true)
	if _, err := f.pool.Exec(ctx, `UPDATE users SET lockout_level = 2, locked_until = now() + interval '15 minutes' WHERE id = $1`, staf); err != nil {
		t.Fatal(err)
	}

	if err := f.svc.ResetPassword(ctx, f.actor(), staf, "sementara456"); err != nil {
		t.Fatal(err)
	}
	locked := scalar[bool](t, f.pool, `SELECT locked_until IS NOT NULL OR lockout_level <> 0 FROM users WHERE id = $1`, staf)
	mustChange := scalar[bool](t, f.pool, `SELECT must_change_password FROM users WHERE id = $1`, staf)
	if locked || !mustChange {
		t.Fatalf("reset password harus membuka kunci dan mewajibkan ganti password, dapat locked=%v mustChange=%v", locked, mustChange)
	}
	leaked := scalar[int](t, f.pool, `SELECT count(*) FROM audit_logs WHERE new_value::text LIKE '%sementara456%' OR old_value::text LIKE '%sementara456%'`)
	if leaked != 0 {
		t.Fatal("password tidak boleh tercatat di audit log")
	}
}
