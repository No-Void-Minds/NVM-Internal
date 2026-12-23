package whiteboard

import (
	"context"
	"fmt"
	"slices"
	"strings"
	"testing"

	"nvm-internal/internal/testdb"
)

// Revisi 81: sebutan di komentar. Calon dan validasi mengikuti aturan lihat papan; notifikasi hanya untuk sebutan
// baru, tidak untuk diri sendiri, dan tidak saat komentar dihapus.
func TestWbSebutanKomentar(t *testing.T) {
	f := setupWb(t)
	ctx := context.Background()
	q := func(sql string, args ...any) {
		t.Helper()
		if _, err := f.pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	var mkt int64
	if err := f.pool.QueryRow(ctx, `SELECT division_id FROM users WHERE id = $1`, f.rina.ID).Scan(&mkt); err != nil {
		t.Fatal(err)
	}
	kr := testdb.Division(t, f.pool, "Creative", true)
	adm := testdb.User(t, f.pool, "adm", "admin", 0, true)
	sari := testdb.User(t, f.pool, "sari", "staff", kr, true) // izin Whiteboard Marketing
	dewi := testdb.User(t, f.pool, "dewi", "staff", kr, true) // tanpa izin
	bot := testdb.User(t, f.pool, "bot", "manager", mkt, true)
	lama := testdb.User(t, f.pool, "lama", "staff", mkt, false)
	boss := testdb.User(t, f.pool, "bos", "direksi", 0, true)
	q(`UPDATE users SET is_service = true WHERE id = $1`, bot)
	q(`INSERT INTO access_requests (requester_id, division_id, kind, requester_division_id, until, status, decided_by, decided_at)
		VALUES ($1, $2, 'whiteboard', $3, now() + interval '2 days', 'approved', $4, now())`, sari, mkt, kr, f.nala.ID)
	// Izin Task tidak membuka Whiteboard.
	q(`INSERT INTO access_requests (requester_id, division_id, kind, requester_division_id, until, status, decided_by, decided_at)
		VALUES ($1, $2, 'task', $3, now() + interval '2 days', 'approved', $4, now())`, dewi, mkt, kr, f.nala.ID)

	people, err := f.svc.MentionCandidates(ctx, f.rina, f.root)
	if err != nil {
		t.Fatal(err)
	}
	ids := []int64{}
	for _, p := range people {
		ids = append(ids, p.ID)
	}
	for _, id := range []int64{f.rina.ID, f.nala.ID, adm, sari} {
		if !slices.Contains(ids, id) {
			t.Errorf("calon tanpa %d: %v", id, ids)
		}
	}
	for _, id := range []int64{dewi, bot, lama, boss} {
		if slices.Contains(ids, id) {
			t.Errorf("calon memuat %d: %v", id, ids)
		}
	}
	// Hub hanya Admin.
	hub, err := f.svc.MentionCandidates(ctx, f.boss(), f.hub)
	if err != nil || len(hub) != 1 || hub[0].ID != adm {
		t.Fatalf("calon Hub %+v %v", hub, err)
	}

	notes := func(user int64) int {
		return f.count(t, `SELECT count(*) FROM notifications WHERE user_id = $1 AND kind = 'wb_mention'`, user)
	}
	tok := func(id int64) string { return fmt.Sprintf("<@%d>", id) }
	card := f.card(t, f.root, KindNote, "")

	if _, err := f.svc.AddComment(ctx, f.rina, f.root, card.ID, "Tolong cek "+tok(f.nala.ID)+" dan aku "+tok(f.rina.ID)+" "+tok(f.nala.ID)); err != nil {
		t.Fatal(err)
	}
	if notes(f.nala.ID) != 1 || notes(f.rina.ID) != 0 {
		t.Fatalf("notifikasi nala %d, rina %d; mau 1 dan 0", notes(f.nala.ID), notes(f.rina.ID))
	}
	var excerpt string
	if err := f.pool.QueryRow(ctx, `SELECT summary->>'excerpt' FROM wb_activity WHERE action = 'comment_added' ORDER BY id DESC LIMIT 1`).Scan(&excerpt); err != nil {
		t.Fatal(err)
	}
	if excerpt != "Tolong cek @nala dan aku @rina @nala" {
		t.Fatalf("ringkasan Aktivitas %q", excerpt)
	}

	for _, who := range []int64{dewi, bot, lama, boss} {
		_, err := f.svc.AddComment(ctx, f.rina, f.root, card.ID, "Hai "+tok(who))
		wantInvalid(t, err, "tidak bisa disebut")
	}
	_, err = f.svc.AddComment(ctx, f.rina, f.root, card.ID, "Hai <@999999>")
	wantInvalid(t, err, "tidak ditemukan")
	var many strings.Builder
	for i := range 21 {
		many.WriteString(tok(int64(i + 1)))
	}
	_, err = f.svc.AddComment(ctx, f.rina, f.root, card.ID, many.String())
	wantInvalid(t, err, "20 orang")

	list, err := f.svc.Comments(ctx, f.rina, f.root, card.ID)
	if err != nil || len(list) != 1 || list[0].Mentions[f.nala.ID] != "nala" || list[0].Mentions[f.rina.ID] != "rina" {
		t.Fatalf("daftar %+v %v", list, err)
	}
	// Ganti nama tidak merusak sebutan.
	q(`UPDATE users SET raw_name = 'Nala Putri' WHERE id = $1`, f.nala.ID)
	list, _ = f.svc.Comments(ctx, f.rina, f.root, card.ID)
	if list[0].Mentions[f.nala.ID] != "Nala Putri" {
		t.Fatalf("nama setelah ganti %q", list[0].Mentions[f.nala.ID])
	}

	// Ubah: hanya sebutan baru yang diberi notifikasi dan dicek.
	if _, err := f.svc.EditComment(ctx, f.rina, list[0].ID, tok(f.nala.ID)+" "+tok(sari)); err != nil {
		t.Fatal(err)
	}
	if notes(f.nala.ID) != 1 || notes(sari) != 1 {
		t.Fatalf("setelah ubah nala %d, sari %d; mau 1 dan 1", notes(f.nala.ID), notes(sari))
	}
	_, err = f.svc.EditComment(ctx, f.rina, list[0].ID, tok(dewi))
	wantInvalid(t, err, "tidak bisa disebut")
	_, err = f.svc.EditComment(ctx, f.rina, list[0].ID, many.String())
	wantInvalid(t, err, "20 orang")

	// Hapus tidak memicu apa pun.
	total := f.count(t, `SELECT count(*) FROM notifications`)
	if _, err := f.svc.DeleteComment(ctx, f.rina, list[0].ID); err != nil {
		t.Fatal(err)
	}
	if n := f.count(t, `SELECT count(*) FROM notifications`); n != total {
		t.Fatalf("hapus komentar mengubah notifikasi %d ke %d", total, n)
	}
}
