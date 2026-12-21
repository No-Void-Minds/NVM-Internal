package panggil

import (
	"context"
	"errors"
	"testing"

	"nvm-internal/internal/access"
	"nvm-internal/internal/apperr"
	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/testdb"
)

// Revisi 69: sasaran per divisi, akun layanan dan nonaktif tidak bisa dipanggil atau memanggil, batas 1 menit per
// orang dan 5 menit untuk Semua, notifikasi dan audit, push tetap terkirim walau jenis panggilan sempat dimatikan.
func TestPanggil(t *testing.T) {
	pool := testdb.Pool(t)
	ctx := context.Background()
	mkt := testdb.Division(t, pool, "Marketing", true)
	cre := testdb.Division(t, pool, "Creative", true)
	staf := testdb.User(t, pool, "staf.m", "staff", mkt, true)
	rekan := testdb.User(t, pool, "rekan.m", "staff", mkt, true)
	manajer := testdb.User(t, pool, "manajer.m", "manager", mkt, true)
	nonaktif := testdb.User(t, pool, "lama.m", "staff", mkt, false)
	lain := testdb.User(t, pool, "staf.c", "staff", cre, true)
	direksi := testdb.User(t, pool, "direksi", "direksi", 0, true)
	cocom := testdb.User(t, pool, "cocom", "manager", mkt, true)
	if _, err := pool.Exec(ctx, `UPDATE users SET is_service = true WHERE id = $1`, cocom); err != nil {
		t.Fatal(err)
	}
	s := NewService(pool)
	div := func(id int64) *int64 { return &id }
	as := func(id int64, role access.Role, d *int64, service bool) Actor {
		return Actor{Sub: access.Subject{ID: id, Role: role, Division: d, Service: service}}
	}
	aStaf := as(staf, access.RoleStaff, div(mkt), false)
	var ve *apperr.Validation
	var fe *ForbiddenError
	var le *LimitError

	list, err := s.Targets(ctx, aStaf, nil)
	if err != nil || list.PickDivision || list.DivisionID == nil || *list.DivisionID != mkt {
		t.Fatalf("sasaran staf: %+v %v", list, err)
	}
	people := list.People
	ids := map[int64]bool{}
	for _, p := range people {
		ids[p.ID] = true
	}
	if len(people) != 2 || !ids[rekan] || !ids[manajer] {
		t.Fatalf("sasaran staf: %+v, mau rekan dan manajer saja", people)
	}

	for _, c := range []struct {
		name string
		a    Actor
		in   Input
		want any
	}{
		{"divisi lain", aStaf, Input{UserIDs: []int64{lain}}, &ve},
		{"nonaktif", aStaf, Input{UserIDs: []int64{nonaktif}}, &ve},
		{"akun layanan dipanggil", aStaf, Input{UserIDs: []int64{cocom}}, &ve},
		{"diri sendiri", aStaf, Input{UserIDs: []int64{staf}}, &ve},
		{"tanpa sasaran", aStaf, Input{}, &ve},
		{"orang dan semua sekaligus", aStaf, Input{UserIDs: []int64{rekan}, Everyone: true}, &ve},
		{"pesan 201", aStaf, Input{UserIDs: []int64{rekan}, Message: string(make([]rune, 201))}, &ve},
		{"staf memilih divisi lain", aStaf, Input{Division: div(cre), UserIDs: []int64{lain}}, &fe},
		{"akun layanan memanggil", as(cocom, access.RoleManager, nil, true), Input{Division: div(mkt), Everyone: true}, &fe},
		{"direksi tanpa divisi", as(direksi, access.RoleDireksi, nil, false), Input{Everyone: true}, &ve},
	} {
		_, err := s.Call(ctx, c.a, c.in)
		ok := false
		switch w := c.want.(type) {
		case **apperr.Validation:
			ok = errors.As(err, w)
		case **ForbiddenError:
			ok = errors.As(err, w)
		}
		if !ok {
			t.Errorf("%s: galat %v, mau %T", c.name, err, c.want)
		}
	}

	res, err := s.Call(ctx, aStaf, Input{UserIDs: []int64{rekan}, Message: "  Rapat di ruang 2  "})
	if err != nil || res.Sent != 1 || res.Names[0] != "rekan.m" {
		t.Fatalf("panggil rekan: %+v %v", res, err)
	}
	var kind, msg string
	if err := pool.QueryRow(ctx, `SELECT n.kind, c.message FROM notifications n JOIN calls c ON c.id = n.call_id
		WHERE n.user_id = $1`, rekan).Scan(&kind, &msg); err != nil || kind != "panggilan" || msg != "Rapat di ruang 2" {
		t.Fatalf("notifikasi rekan: %q %q %v", kind, msg, err)
	}
	if _, err := s.Call(ctx, aStaf, Input{UserIDs: []int64{rekan, manajer}}); !errors.As(err, &le) || le.RetryAfter < 1 || le.RetryAfter > 60 {
		t.Fatalf("panggil ulang dalam 1 menit: %v", err)
	}
	if _, err := s.Call(ctx, aStaf, Input{UserIDs: []int64{manajer}}); err != nil {
		t.Fatalf("orang lain tetap bisa dipanggil: %v", err)
	}
	if _, err := pool.Exec(ctx, `UPDATE calls SET created_at = now() - interval '61 seconds'`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Call(ctx, aStaf, Input{UserIDs: []int64{rekan}}); err != nil {
		t.Fatalf("panggil lagi sesudah 1 menit: %v", err)
	}

	if _, err := pool.Exec(ctx, `UPDATE calls SET created_at = now() - interval '61 seconds'`); err != nil {
		t.Fatal(err)
	}
	res, err = s.Call(ctx, aStaf, Input{Everyone: true})
	if err != nil || res.Sent != 2 {
		t.Fatalf("semua anggota: %+v %v", res, err)
	}
	if _, err := s.Call(ctx, aStaf, Input{Everyone: true}); !errors.As(err, &le) || le.RetryAfter <= 60 {
		t.Fatalf("semua lagi dalam 5 menit: %v", err)
	}
	if _, err := pool.Exec(ctx, `UPDATE calls SET created_at = now() - interval '301 seconds'`); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Call(ctx, aStaf, Input{Everyone: true}); err != nil {
		t.Fatalf("semua sesudah 5 menit: %v", err)
	}

	aDireksi := as(direksi, access.RoleDireksi, nil, false)
	if l, err := s.Targets(ctx, aDireksi, nil); err != nil || !l.PickDivision || len(l.People) != 0 {
		t.Fatalf("direksi tanpa divisi: %+v %v", l, err)
	}
	// Revisi 78 e5: Direksi memanggil divisi di daftar lihatnya saja.
	if _, err := s.Targets(ctx, aDireksi, div(cre)); !errors.As(err, &fe) {
		t.Fatalf("direksi ke Creative di luar daftar lihat: %v", err)
	}
	aDireksi.Sub.Sees = []int64{cre}
	if l, err := s.Targets(ctx, aDireksi, div(cre)); err != nil || len(l.People) != 1 || l.People[0].ID != lain {
		t.Fatalf("sasaran direksi di Creative: %+v %v", l, err)
	}
	if res, err := s.Call(ctx, aDireksi, Input{Division: div(cre), UserIDs: []int64{lain}}); err != nil || res.Sent != 1 {
		t.Fatalf("direksi memanggil Creative: %+v %v", res, err)
	}

	var audits int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM audit_logs WHERE action = 'call_sent'`).Scan(&audits); err != nil || audits != 6 {
		t.Fatalf("audit panggilan: %d %v, mau 6", audits, err)
	}

	// Push panggilan tidak bisa dimatikan: baris pengaturan lama yang memuatnya tetap diabaikan.
	if _, err := pool.Exec(ctx, `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, device_label)
		VALUES ($1, 'https://fcm.googleapis.com/x', 'k', 'a', 'Uji')`, lain); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO notification_settings (user_id, push_muted_kinds) VALUES ($1, '{panggilan}')`, lain); err != nil {
		t.Fatal(err)
	}
	var nid int64
	if err := pool.QueryRow(ctx, `SELECT id FROM notifications WHERE user_id = $1 AND kind = 'panggilan'`, lain).Scan(&nid); err != nil {
		t.Fatal(err)
	}
	targets, err := sqlc.New(pool).PushTargets(ctx, nid)
	if err != nil || len(targets) != 1 || targets[0].CallerName != "direksi" {
		t.Fatalf("push panggilan: %+v %v", targets, err)
	}
}
