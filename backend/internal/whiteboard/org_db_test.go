package whiteboard

import (
	"context"
	"errors"
	"testing"
	"time"

	"nvm-internal/internal/access"
	"nvm-internal/internal/testdb"
)

// Revisi 63 O4: Hub NVM, papan divisi, hak tulis per papan, pindah antarsubtree (docs/organisasi.md bagian 3).

type o4 struct {
	wbFixture
	creative               int64
	cici, spvC, admin, dir Actor
	mkHome, crHome         string
}

func setupO4(t *testing.T) o4 {
	t.Helper()
	f := setupWb(t)
	pool := f.pool
	if _, err := pool.Exec(context.Background(), `UPDATE divisions SET is_active = true WHERE name = 'Marketing'`); err != nil {
		t.Fatal(err)
	}
	o := o4{wbFixture: f, creative: testdb.Division(t, pool, "Creative", true)}
	o.cici = member(testdb.User(t, pool, "cici", "staff", o.creative, true), access.RoleStaff, o.creative)
	o.spvC = member(testdb.User(t, pool, "spvc", "spv", o.creative, true), access.RoleSPV, o.creative)
	id := testdb.User(t, pool, "adm", "admin", 0, true)
	o.admin = Actor{ID: id, Sub: access.Subject{ID: id, Role: access.RoleAdmin}}
	id = testdb.User(t, pool, "bos", "direksi", 0, true)
	o.dir = member(id, access.RoleDireksi, testdb.DireksiDivision(t, pool))
	// Hub dibuka ulang: Creative baru dibuat sesudah setupWb membuka Hub, jadi papannya dibuat sekarang.
	root, err := f.svc.Board(context.Background(), o.admin, RootID)
	if err != nil {
		t.Fatal(err)
	}
	if root.Title != "Hub NVM" {
		t.Fatalf("judul akar %q", root.Title)
	}
	for _, c := range root.Cards {
		if c.Ref == nil {
			continue
		}
		switch c.Ref.Title {
		case "Marketing":
			o.mkHome = c.Ref.ID
		case "Creative":
			o.crHome = c.Ref.ID
		}
	}
	if o.mkHome == "" || o.crHome == "" {
		t.Fatalf("papan divisi tidak dibuat: %+v", root.Cards)
	}
	return o
}

// wantNoAccess: papan di luar penglihatan pelaku (revisi 68), bukan sekadar hanya baca.
func wantNoAccess(t *testing.T, err error) {
	t.Helper()
	var na *NoAccessError
	if !errors.As(err, &na) {
		t.Fatalf("mau NoAccessError, dapat %v", err)
	}
}

// lihat memberi pelaku izin lihat Whiteboard divisi lain selama satu jam, seperti permintaan akses yang disetujui.
func lihat(a Actor, division int64) Actor {
	a.Sub.Grants = []access.Grant{{Kind: access.KindWhiteboard, Division: division, Until: time.Now().Add(time.Hour)}}
	return a
}

func wantForbidden(t *testing.T, err error, msg string) {
	t.Helper()
	var fe *ForbiddenError
	if !errors.As(err, &fe) || fe.Message != msg {
		t.Fatalf("mau 403 %q, dapat %v", msg, err)
	}
}

func (o o4) note(t *testing.T, a Actor, board string) (Card, error) {
	t.Helper()
	return o.svc.CreateCard(context.Background(), a, board, CardInput{Kind: KindNote, X: 0, Y: 0, W: 200, H: 120})
}

func TestO4HakTulisPerPapan(t *testing.T) {
	o := setupO4(t)
	ctx := context.Background()
	// Revisi 68: Hub dan papan divisi lain tidak terlihat; dengan izin lihat, papan divisi lain hanya dibaca.
	rinaLihat, nalaLihat := lihat(o.rina, o.creative), lihat(o.nala, o.creative)
	_, err := o.note(t, o.rina, RootID)
	wantNoAccess(t, err)
	// Revisi 73: Admin menulis di Hub; Direksi tidak melihat Hub maupun papan divisi lain.
	if _, err := o.note(t, o.admin, RootID); err != nil {
		t.Fatalf("Admin di Hub: %v", err)
	}
	_, err = o.note(t, o.dir, RootID)
	wantNoAccess(t, err)
	_, err = o.note(t, o.dir, o.mkHome)
	wantNoAccess(t, err)
	if _, err := o.note(t, o.rina, o.mkHome); err != nil {
		t.Fatalf("Staf di papan divisinya: %v", err)
	}
	_, err = o.note(t, o.rina, o.crHome)
	wantNoAccess(t, err)
	_, err = o.note(t, rinaLihat, o.crHome)
	wantForbidden(t, err, msgOtherDivision)
	_, err = o.note(t, nalaLihat, o.crHome)
	wantForbidden(t, err, msgOtherDivision)
	if _, err := o.note(t, o.admin, o.crHome); err != nil {
		t.Fatalf("Admin di papan divisi lain: %v", err)
	}
	for _, c := range []struct {
		a     Actor
		board string
		want  bool
	}{{rinaLihat, o.crHome, false}, {o.cici, o.crHome, true}, {o.admin, RootID, true}, {o.admin, o.mkHome, true}, {o.dir, RootID, false}, {o.dir, o.mkHome, false}} {
		got, err := o.svc.CanWrite(ctx, c.a, c.board)
		var na *NoAccessError
		if (err != nil && (c.want || !errors.As(err, &na))) || got != c.want {
			t.Fatalf("CanWrite %d %s = %v %v, mau %v", c.a.ID, c.board, got, err, c.want)
		}
	}

	// Papan baru mewarisi divisi induknya; tampilan papan membawa divisi untuk tanda hanya baca.
	child := o.board(t, o.mkHome, "Kampanye")
	view, err := o.svc.Board(ctx, o.admin, child.Ref.ID)
	if err != nil || view.DivisionID == nil || view.DivisionName != "Marketing" || !view.CanRename {
		t.Fatalf("papan anak %+v %v", view, err)
	}
	if view, _ := o.svc.Board(ctx, o.rina, child.Ref.ID); !view.CanRename {
		t.Fatal("anggota divisi tidak bisa mengganti judul papan anak")
	}

	// Judul: Hub hanya Admin, papan divisi tidak bisa diganti siapa pun.
	_, err = o.svc.RenameBoard(ctx, o.rina, RootID, "Hub", 2)
	wantNoAccess(t, err)
	_, err = o.svc.RenameBoard(ctx, o.dir, RootID, "Hub", 2)
	wantNoAccess(t, err)
	hub, _ := o.svc.Board(ctx, o.admin, RootID)
	if !hub.CanRename {
		t.Fatal("Admin tidak bisa mengganti nama Hub")
	}
	if _, err := o.svc.RenameBoard(ctx, o.admin, RootID, "Hub NVM Baru", hub.Version); err != nil {
		t.Fatal(err)
	}
	_, err = o.svc.RenameBoard(ctx, o.admin, o.mkHome, "Pemasaran", 1)
	wantInvalid(t, err, "Papan divisi tidak bisa")

	// Papan divisi tidak bisa dihapus atau dipindah, juga oleh Admin.
	var homeCard string
	hub, _ = o.svc.Board(ctx, o.admin, RootID)
	for _, c := range hub.Cards {
		if c.Ref != nil && c.Ref.ID == o.mkHome {
			homeCard = c.ID
		}
	}
	_, _, err = o.svc.DeleteCards(ctx, o.admin, RootID, []string{homeCard}, nil)
	wantInvalid(t, err, "Papan divisi tidak bisa")
	_, err = o.svc.MoveCards(ctx, o.admin, RootID, []string{homeCard}, o.crHome)
	wantInvalid(t, err, "Papan divisi tidak bisa")

	// Komentar: menulis butuh hak papan; menghapus komentar orang lain oleh pemimpin divisi papan itu.
	cn, _ := o.note(t, o.cici, o.crHome)
	if _, err := o.svc.AddComment(ctx, o.cici, o.crHome, cn.ID, "Cek"); err != nil {
		t.Fatal(err)
	}
	_, err = o.svc.AddComment(ctx, nalaLihat, o.crHome, cn.ID, "Dari Marketing")
	wantForbidden(t, err, msgOtherDivision)
	list, _ := o.svc.Comments(ctx, rinaLihat, o.crHome, cn.ID)
	_, err = o.svc.DeleteComment(ctx, nalaLihat, list[0].ID)
	wantForbidden(t, err, msgOtherDivision)
	if mod, _ := o.svc.CanModerate(ctx, o.spvC, o.crHome); !mod {
		t.Fatal("SPV divisi papan tidak memoderasi")
	}
	if mod, _ := o.svc.CanModerate(ctx, o.cici, o.crHome); mod {
		t.Fatal("Staf memoderasi")
	}
	if _, err := o.svc.DeleteComment(ctx, o.spvC, list[0].ID); err != nil {
		t.Fatalf("SPV menghapus komentar di divisinya: %v", err)
	}

	// Tempat sampah: pulihkan sesuai hak ubah papan asal.
	batch, _, err := o.svc.DeleteCards(ctx, o.cici, o.crHome, []string{cn.ID}, nil)
	if err != nil {
		t.Fatal(err)
	}
	trash, _ := o.svc.Trash(ctx, o.rina)
	for _, b := range trash {
		if b.Batch == batch {
			t.Fatal("Tempat sampah memuat papan divisi lain tanpa izin lihat")
		}
	}
	trash, _ = o.svc.Trash(ctx, rinaLihat)
	for _, b := range trash {
		if b.Batch == batch && b.CanRestore {
			t.Fatal("Staf divisi lain boleh memulihkan")
		}
	}
	_, err = o.svc.Restore(ctx, rinaLihat, batch)
	wantForbidden(t, err, msgOtherDivision)
	if _, err := o.svc.Restore(ctx, o.cici, batch); err != nil {
		t.Fatal(err)
	}
}

// Pindah antarsubtree: hak papan asal dan tujuan, divisi seluruh subtree (termasuk yang di Tempat sampah) ikut tujuan.
func TestO4PindahAntarSubtree(t *testing.T) {
	o := setupO4(t)
	ctx := context.Background()
	top := o.board(t, o.mkHome, "Atas")
	inner, err := o.svc.CreateCard(ctx, o.rina, top.Ref.ID, CardInput{Kind: KindBoard, Title: "Dalam", W: 200, H: 120})
	if err != nil {
		t.Fatal(err)
	}
	gone, _ := o.svc.CreateCard(ctx, o.rina, top.Ref.ID, CardInput{Kind: KindBoard, Title: "Terhapus", W: 200, H: 120})
	if _, _, err := o.svc.DeleteCards(ctx, o.rina, top.Ref.ID, []string{gone.ID}, nil); err != nil {
		t.Fatal(err)
	}
	division := func(board string) *int64 {
		t.Helper()
		var d *int64
		if err := o.pool.QueryRow(ctx, `SELECT division_id FROM wb_boards WHERE id = $1`, board).Scan(&d); err != nil {
			t.Fatal(err)
		}
		return d
	}

	// Tujuan yang tidak terlihat ditolak seperti papan yang tidak ada.
	_, err = o.svc.MoveCards(ctx, o.rina, o.mkHome, []string{top.ID}, o.crHome)
	wantInvalid(t, err, "tidak ditemukan")
	_, err = o.svc.MoveCards(ctx, lihat(o.rina, o.creative), o.mkHome, []string{top.ID}, o.crHome)
	wantForbidden(t, err, msgOtherDivision)
	_, err = o.svc.MoveCards(ctx, lihat(o.cici, *o.rina.Sub.Division), o.mkHome, []string{top.ID}, o.crHome)
	wantForbidden(t, err, msgOtherDivision)
	_, err = o.svc.MoveCards(ctx, o.rina, o.mkHome, []string{top.ID}, RootID)
	wantInvalid(t, err, "tidak ditemukan")

	// Ke Hub oleh Admin: jadi papan bersama.
	if _, err := o.svc.MoveCards(ctx, o.admin, o.mkHome, []string{top.ID}, RootID); err != nil {
		t.Fatal(err)
	}
	for _, b := range []string{top.Ref.ID, inner.Ref.ID, gone.Ref.ID} {
		if d := division(b); d != nil {
			t.Fatalf("papan %s masih berdivisi %d", b, *d)
		}
	}
	// Admin memindah ke Creative: seluruh subtree ikut Creative, termasuk papan di Tempat sampah.
	if _, err := o.svc.MoveCards(ctx, o.admin, RootID, []string{top.ID}, o.crHome); err != nil {
		t.Fatal(err)
	}
	for _, b := range []string{top.Ref.ID, inner.Ref.ID, gone.Ref.ID} {
		if d := division(b); d == nil || *d != o.creative {
			t.Fatalf("papan %s divisi %v, mau Creative", b, d)
		}
	}
	if _, err := o.note(t, o.rina, inner.Ref.ID); err == nil {
		t.Fatal("Marketing masih menulis di papan yang sudah pindah ke Creative")
	}
	opts, _ := o.svc.Boards(ctx, o.rina)
	for _, b := range opts {
		if b.ID == inner.Ref.ID && b.CanWrite {
			t.Fatal("pilihan pindah menawarkan papan divisi lain")
		}
	}
}

// Papan divisi baru dibuat saat Hub dibuka, dan judulnya mengikuti nama divisi.
func TestO4PapanDivisiBaru(t *testing.T) {
	o := setupO4(t)
	ctx := context.Background()
	testdb.Division(t, o.pool, "Finance", true)
	testdb.Division(t, o.pool, "Lama", false)
	if _, err := o.pool.Exec(ctx, `UPDATE divisions SET raw_name = 'Kreatif' WHERE id = $1`, o.creative); err != nil {
		t.Fatal(err)
	}
	hub, err := o.svc.Board(ctx, o.admin, RootID)
	if err != nil {
		t.Fatal(err)
	}
	titles := map[string]int{}
	for _, c := range hub.Cards {
		if c.Ref != nil {
			titles[c.Ref.Title]++
		}
	}
	if titles["Finance"] != 1 || titles["Lama"] != 0 || titles["Kreatif"] != 1 || titles["Creative"] != 0 || titles["Marketing"] != 1 {
		t.Fatalf("papan di Hub %v", titles)
	}
	// Membuka lagi tidak membuat papan ganda.
	hub, _ = o.svc.Board(ctx, o.admin, RootID)
	// Empat: Marketing, Kreatif, Finance, dan Papan Direksi (revisi 73).
	if n := o.count(t, `SELECT count(*) FROM wb_boards WHERE is_division_home`); n != 4 {
		t.Fatalf("papan divisi %d, mau 4", n)
	}
}

// Hub: pesan tulis di papan divisi lain ditolak dengan pesan yang sama dengan REST; papan sendiri diteruskan.
func TestO4HubPerPapan(t *testing.T) {
	o := setupO4(t)
	h := NewHub(o.svc)
	// Dengan izin lihat Creative: bergabung boleh, menulis ditolak.
	c := NewClient(o.rina.ID, "rina", nil, lihat(o.rina, o.creative).Sub)
	if !h.Register(c) {
		t.Fatal("daftar ditolak")
	}
	hc := hubClient{c, t}
	hc.do(h, msg{"t": "join", "board": o.crHome})
	hc.do(h, msg{"t": "grab", "ids": []string{"x"}})
	if d := last(hc.drain(), "denied"); d == nil || d["message"] != msgOtherDivision {
		t.Fatalf("grab di papan divisi lain: %v", d)
	}
	hc.do(h, msg{"t": "join", "board": o.mkHome})
	hc.do(h, msg{"t": "grab", "ids": []string{"x"}})
	out := hc.drain()
	if last(out, "denied") != nil || last(out, "grab_result") == nil {
		t.Fatalf("grab di papan sendiri: %v", out)
	}
}

// Revisi 66: papan divisi yang dihapus beserta isinya disembunyikan dari Hub, daftar, dan pencarian, tanpa disentuh.
func TestPapanDivisiTerhapusTersembunyi(t *testing.T) {
	o := setupO4(t)
	ctx := context.Background()
	if _, err := o.note(t, o.cici, o.crHome); err != nil {
		t.Fatal(err)
	}
	before := o.count(t, `SELECT count(*) FROM wb_cards WHERE board_id = $1::uuid`, o.crHome)
	if _, err := o.pool.Exec(ctx, `UPDATE users SET is_active = false WHERE division_id = $1`, o.creative); err != nil {
		t.Fatal(err)
	}
	if _, err := o.pool.Exec(ctx, `UPDATE divisions SET is_active = false, deleted_at = now(), deleted_by = $2 WHERE id = $1`, o.creative, o.admin.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := o.svc.Board(ctx, o.admin, o.crHome); !errors.Is(err, ErrNotFound) {
		t.Fatalf("buka papan divisi terhapus: err %v, mau ErrNotFound", err)
	}
	hub, err := o.svc.Board(ctx, o.admin, RootID)
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range hub.Cards {
		if c.Ref != nil && c.Ref.ID == o.crHome {
			t.Fatal("kartu papan divisi terhapus masih di Hub")
		}
	}
	boards, err := o.svc.Boards(ctx, o.admin)
	if err != nil {
		t.Fatal(err)
	}
	for _, b := range boards {
		if b.ID == o.crHome {
			t.Fatal("papan divisi terhapus masih di pilihan papan")
		}
	}
	if hits, err := o.svc.Search(ctx, seeAll, "Creative"); err != nil || len(hits) != 0 {
		t.Fatalf("pencarian papan divisi terhapus: %+v (err %v)", hits, err)
	}
	if n := o.count(t, `SELECT count(*) FROM wb_cards WHERE board_id = $1::uuid`, o.crHome); n != before {
		t.Fatalf("isi papan berubah: %d, sebelumnya %d", n, before)
	}
	// Hub tidak membuatkan papan baru untuk divisi terhapus.
	if n := o.count(t, `SELECT count(*) FROM wb_boards WHERE division_id = $1 AND is_division_home`, o.creative); n != 1 {
		t.Fatalf("papan divisi Creative %d, mau 1", n)
	}
}
