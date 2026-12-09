package audit

import (
	"context"
	"testing"
	"time"

	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/testdb"
)

func TestListFiltersAndPaginates(t *testing.T) {
	pool := testdb.Pool(t)
	ctx := context.Background()
	q := sqlc.New(pool)
	division := testdb.Division(t, pool, "Marketing", true)
	admin := testdb.User(t, pool, "admin.a", "admin", division, true)
	staf := testdb.User(t, pool, "staf.a", "staff", division, true)

	for range PageSize + 5 {
		if err := UserEvent(ctx, q, &staf, "login_success", nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	if err := Record(ctx, q, Entry{ActorID: &admin, Action: "user_deactivated", Entity: "user", EntityID: "2"}); err != nil {
		t.Fatal(err)
	}

	rows, hasMore, err := List(ctx, q, Filter{Page: 1})
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != PageSize || !hasMore {
		t.Fatalf("halaman 1: %d baris, hasMore=%v; mau %d baris dan masih ada halaman berikutnya", len(rows), hasMore, PageSize)
	}
	if rows[0].Action != "user_deactivated" {
		t.Fatalf("baris pertama %q, mau yang paling baru (user_deactivated)", rows[0].Action)
	}
	if !rows[0].TargetUserName.Valid || rows[0].TargetUserName.String != "staf.a" {
		t.Fatalf("nama sasaran %+v, mau staf.a", rows[0].TargetUserName)
	}

	rows, hasMore, err = List(ctx, q, Filter{Page: 2})
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 6 || hasMore {
		t.Fatalf("halaman 2: %d baris, hasMore=%v; mau 6 baris dan halaman terakhir", len(rows), hasMore)
	}

	rows, _, err = List(ctx, q, Filter{Category: "account", ActorID: &admin})
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 1 || !rows[0].ActorName.Valid || rows[0].ActorName.String != "admin.a" {
		t.Fatalf("filter kategori akun dan pelaku admin: %+v", rows)
	}

	future := time.Now().Add(time.Hour)
	rows, _, err = List(ctx, q, Filter{From: &future})
	if err != nil {
		t.Fatal(err)
	}
	if len(rows) != 0 {
		t.Fatalf("filter tanggal di masa depan harus kosong, dapat %d baris", len(rows))
	}

	if _, _, err := List(ctx, q, Filter{Category: "ngawur"}); err != ErrUnknownCategory {
		t.Fatalf("kategori asing: err %v, mau ErrUnknownCategory", err)
	}
}

// O5: filter divisi memakai divisi pelaku saat ini; "Tanpa divisi" untuk pelaku tanpa divisi dan baris Sistem.
func TestListFilterDivisi(t *testing.T) {
	pool := testdb.Pool(t)
	ctx := context.Background()
	q := sqlc.New(pool)
	marketing := testdb.Division(t, pool, "Marketing", true)
	creative := testdb.Division(t, pool, "Creative", true)
	admin := testdb.User(t, pool, "admin.a", "admin", marketing, true)
	stafM := testdb.User(t, pool, "staf.m", "staff", marketing, true)
	stafC := testdb.User(t, pool, "staf.c", "staff", creative, true)
	for _, id := range []int64{admin, stafM, stafC} {
		if err := UserEvent(ctx, q, &id, "login_success", nil, nil); err != nil {
			t.Fatal(err)
		}
	}
	if err := Record(ctx, q, Entry{Action: "user_updated", Entity: "user", EntityID: "1"}); err != nil {
		t.Fatal(err)
	}

	actors := func(f Filter) []string {
		t.Helper()
		rows, _, err := List(ctx, q, f)
		if err != nil {
			t.Fatal(err)
		}
		out := []string{}
		for _, r := range rows {
			out = append(out, r.ActorName.String)
		}
		return out
	}
	if got := actors(Filter{Division: &creative}); len(got) != 1 || got[0] != "staf.c" {
		t.Fatalf("divisi Creative: %v, mau hanya staf.c", got)
	}
	if got := actors(Filter{NoDivision: true}); len(got) != 2 || got[0] != "" || got[1] != "admin.a" {
		t.Fatalf("tanpa divisi: %v, mau baris Sistem lalu admin.a", got)
	}
	// Orang pindah divisi: catatan lamanya ikut divisi barunya.
	if _, err := pool.Exec(ctx, `UPDATE users SET division_id = $1 WHERE id = $2`, creative, stafM); err != nil {
		t.Fatal(err)
	}
	if got := actors(Filter{Division: &creative}); len(got) != 2 {
		t.Fatalf("sesudah staf.m pindah ke Creative: %v, mau dua pelaku", got)
	}
}
