package testdb

import (
	"context"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
)

// Revisi 63 O4: turun, naik, turun 000035 di transaksi yang di-rollback, dengan papan akar berisi kartu, papan
// bertingkat, garis, dan kartu di Tempat sampah. Naik memindah semuanya ke papan Commerce dengan posisi tetap dan
// memberi divisi Commerce ke seluruh subtree; turun mengembalikan isi dan judul akar persis.
func TestTurunNaik000035(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	commerce := Division(t, pool, "Commerce", true)
	Division(t, pool, "Marketing", true)
	Division(t, pool, "Lama", false)
	u := User(t, pool, "staf.wb", "staff", commerce, true)
	var root, child, grand, note, boardCard, trashed string
	q := func(sql string, dst *string, args ...any) {
		t.Helper()
		if err := pool.QueryRow(ctx, sql, args...).Scan(dst); err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
	}
	q(`INSERT INTO wb_boards (is_root, title, created_by, updated_by) VALUES (true, 'Whiteboard', $1, $1) RETURNING id`, &root, u)
	q(`INSERT INTO wb_boards (parent_id, title, created_by, updated_by) VALUES ($1, 'Kampanye', $2, $2) RETURNING id`, &child, root, u)
	q(`INSERT INTO wb_boards (parent_id, title, created_by, updated_by) VALUES ($1, 'Desember', $2, $2) RETURNING id`, &grand, child, u)
	q(`INSERT INTO wb_cards (board_id, kind, x, y, w, h, content, created_by, updated_by)
		VALUES ($1, 'note', 37, 91, 200, 120, '{}', $2, $2) RETURNING id`, &note, root, u)
	q(`INSERT INTO wb_cards (board_id, kind, ref_board_id, x, y, w, h, content, created_by, updated_by)
		VALUES ($1, 'board', $2, 400, 0, 200, 120, '{}', $3, $3) RETURNING id`, &boardCard, root, child, u)
	q(`INSERT INTO wb_cards (board_id, kind, x, y, w, h, content, created_by, updated_by, deleted_at, deleted_by, deleted_batch)
		VALUES ($1, 'note', 0, 300, 200, 120, '{}', $2, $2, now(), $2, gen_random_uuid()) RETURNING id`, &trashed, root, u)
	var conn string
	q(`INSERT INTO wb_connectors (board_id, from_card_id, to_card_id, created_by, updated_by)
		VALUES ($1, $2, $3, $4, $4) RETURNING id`, &conn, root, note, boardCard, u)

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	// Keadaan sebelum O4: kolom O4 belum ada.
	if _, err := tx.Exec(ctx, downSQL(t, "000035_org_whiteboard.down.sql")); err != nil {
		t.Fatalf("turun 000035 awal: %v", err)
	}
	if _, err := tx.Exec(ctx, downSQL(t, "000035_org_whiteboard.up.sql")); err != nil {
		t.Fatalf("naik 000035: %v", err)
	}
	one := func(tx pgx.Tx, sql string, args ...any) string {
		t.Helper()
		var s string
		if err := tx.QueryRow(ctx, sql, args...).Scan(&s); err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
		return s
	}
	if got := one(tx, `SELECT title || '|' || coalesce((SELECT old FROM org_migration_backup WHERE tbl = 'wb_boards' AND col = 'title'), '')
		FROM wb_boards WHERE id = $1`, root); got != "Hub NVM|Whiteboard" {
		t.Fatalf("judul akar dan cadangan %q", got)
	}
	// Hub hanya berisi kartu papan divisi aktif (Commerce, Marketing), judulnya nama divisi.
	if got := one(tx, `SELECT string_agg(b.title, ',' ORDER BY b.title) FROM wb_cards c JOIN wb_boards b ON b.id = c.ref_board_id
		WHERE c.board_id = $1`, root); got != "Commerce,Marketing" {
		t.Fatalf("isi Hub %q", got)
	}
	home := one(tx, `SELECT id::text FROM wb_boards WHERE is_division_home AND division_id = $1`, commerce)
	if got := one(tx, `SELECT count(*)::text FROM wb_cards WHERE board_id = $1 AND id IN ($2, $3, $4)`, home, note, boardCard, trashed); got != "3" {
		t.Fatalf("kartu di papan Commerce %s, mau 3", got)
	}
	if got := one(tx, `SELECT x || ',' || y FROM wb_cards WHERE id = $1`, note); got != "37,91" {
		t.Fatalf("posisi kartu berubah: %s", got)
	}
	if got := one(tx, `SELECT board_id::text FROM wb_connectors WHERE id = $1`, conn); got != home {
		t.Fatal("garis tidak ikut ke papan Commerce")
	}
	if got := one(tx, `SELECT parent_id::text FROM wb_boards WHERE id = $1`, child); got != home {
		t.Fatal("papan anak tidak ikut ke papan Commerce")
	}
	if got := one(tx, `SELECT count(*)::text FROM wb_boards WHERE id IN ($1, $2, $3) AND division_id = $4`, home, child, grand, commerce); got != "3" {
		t.Fatalf("subtree Commerce berdivisi %s dari 3", got)
	}

	if _, err := tx.Exec(ctx, downSQL(t, "000035_org_whiteboard.down.sql")); err != nil {
		t.Fatalf("turun 000035: %v", err)
	}
	if got := one(tx, `SELECT title FROM wb_boards WHERE id = $1`, root); got != "Whiteboard" {
		t.Fatalf("judul akar sesudah turun %q", got)
	}
	if got := one(tx, `SELECT count(*)::text FROM wb_cards WHERE board_id = $1`, root); got != "3" {
		t.Fatalf("kartu akar sesudah turun %s, mau 3", got)
	}
	if got := one(tx, `SELECT count(*)::text FROM wb_boards`); got != "3" {
		t.Fatalf("papan sesudah turun %s, mau 3 (papan divisi dibuang)", got)
	}
	if got := one(tx, `SELECT parent_id::text || '|' || (SELECT board_id::text FROM wb_connectors WHERE id = $2) FROM wb_boards WHERE id = $1`,
		child, conn); got != root+"|"+root {
		t.Fatalf("papan anak dan garis sesudah turun %s", got)
	}
}

// Pagar naik 000035 sama dengan 000033 dan 000034.
func TestNaik000035TanpaCommerce(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	Division(t, pool, "Marketing", true)
	b := downSQL(t, "000035_org_whiteboard.up.sql")
	start, end := strings.Index(b, "DO $$"), strings.Index(b, "$$;")
	if start < 0 || end < 0 {
		t.Fatal("blok DO tidak ditemukan di 000035 up")
	}
	block := strings.Replace(b[start:end+3], `current_database() LIKE '%\_test'`, `'nvm_internal' LIKE '%\_test'`, 1)
	if block == b[start:end+3] {
		t.Fatal("syarat nama database tidak ditemukan di blok DO")
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `CREATE TEMP TABLE org_commerce_wb (id bigint NOT NULL) ON COMMIT DROP`); err != nil {
		t.Fatal(err)
	}
	_, err = tx.Exec(ctx, block)
	if err == nil || !strings.Contains(err.Error(), "tepat satu divisi bernama Commerce, ditemukan 0") {
		t.Errorf("naik tanpa Commerce: %v, mau ditolak pagar", err)
	}
}
