package account

import (
	"context"
	"errors"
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

// Revisi 63: minimal satu Direksi atau Admin manusia aktif (menggantikan "Admin atau Manajer").
func TestLastKeeperProtected(t *testing.T) {
	f := setup(t)
	ctx := context.Background()
	d1 := testdb.User(t, f.pool, "direksi.a", "direksi", 0, true)
	d2 := testdb.User(t, f.pool, "direksi.b", "direksi", 0, true)
	// Pelaku Direksi yang nonaktif hanya dipakai untuk memanggil servis; sesinya tidak diuji di sini.
	d3 := testdb.User(t, f.pool, "direksi.c", "direksi", 0, false)
	act := func(id int64) Actor { return Actor{ID: id, Role: access.RoleDireksi} }

	// Tiga penjaga aktif (Admin, dua Direksi): menonaktifkan dua di antaranya boleh.
	for _, target := range []int64{f.admin, d2} {
		if err := f.svc.SetActive(ctx, act(d1), target, false); err != nil {
			t.Fatalf("menonaktifkan penjaga %d dari beberapa: %v", target, err)
		}
	}
	// Tinggal d1: menonaktifkan atau menurunkannya ditolak.
	if err := f.svc.SetActive(ctx, act(d3), d1, false); !errors.Is(err, ErrLastKeeper) {
		t.Fatalf("menonaktifkan penjaga terakhir: err %v, mau ErrLastKeeper", err)
	}
	_, err := f.svc.Update(ctx, act(d3), d1, UpdateInput{Name: "Direksi A", Role: access.RoleManager, Division: &f.marketing})
	if !errors.Is(err, ErrLastKeeper) {
		t.Fatalf("menurunkan penjaga terakhir: err %v, mau ErrLastKeeper", err)
	}
	// Manajer aktif tidak lagi dihitung penjaga.
	testdb.User(t, f.pool, "manajer.a", "manager", f.marketing, true)
	if err := f.svc.SetActive(ctx, act(d3), d1, false); !errors.Is(err, ErrLastKeeper) {
		t.Fatalf("Manajer dihitung penjaga: err %v", err)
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
