package testdb

import (
	"context"
	"os"
	"strings"
	"testing"
)

// Revisi 63 O3: turun lalu naik 000034 di transaksi yang di-rollback. Turun membuang kolom divisi Timeline dan
// Important Notes tanpa menghapus baris; naik memasukkan semua isi ke Commerce dengan urutan catatan tetap.
func TestTurunNaik000034(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	commerce := Division(t, pool, "Commerce", true)
	marketing := Division(t, pool, "Marketing", true)
	staf := User(t, pool, "staf.t", "staff", marketing, true)
	if _, err := pool.Exec(ctx, `INSERT INTO timeline_events (category, title, start_date, division_id, created_by, updated_by)
		VALUES ('launching', 'Rilis', '2026-12-01', $1, $2, $2)`, marketing, staf); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO timeline_events (category, start_date, user_id, absence_type, division_id, created_by, updated_by)
		VALUES ('kehadiran', '2026-12-02', $2, 'sakit', $1, $2, $2)`, marketing, staf); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO timeline_notes (title, position, division_id, created_by, updated_by)
		VALUES ('Kedua', 1, $1, $2, $2), ('Pertama', 0, $1, $2, $2), ('Lain', 0, $3, $2, $2)`, marketing, staf, commerce); err != nil {
		t.Fatal(err)
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, downSQL(t, "000034_org_timeline.down.sql")); err != nil {
		t.Fatalf("turun 000034: %v", err)
	}
	var cols, events, notes int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM information_schema.columns
		WHERE column_name = 'division_id' AND table_name IN ('timeline_events', 'timeline_notes')`).Scan(&cols); err != nil {
		t.Fatal(err)
	}
	if err := tx.QueryRow(ctx, `SELECT (SELECT count(*) FROM timeline_events), (SELECT count(*) FROM timeline_notes)`).Scan(&events, &notes); err != nil {
		t.Fatal(err)
	}
	if cols != 0 || events != 2 || notes != 3 {
		t.Fatalf("sesudah turun: %d kolom, %d event, %d catatan; mau 0, 2, 3", cols, events, notes)
	}

	if _, err := tx.Exec(ctx, downSQL(t, "000034_org_timeline.up.sql")); err != nil {
		t.Fatalf("naik 000034: %v", err)
	}
	var other int
	if err := tx.QueryRow(ctx, `SELECT (SELECT count(*) FROM timeline_events WHERE division_id <> $1)
		+ (SELECT count(*) FROM timeline_notes WHERE division_id <> $1)`, commerce).Scan(&other); err != nil || other != 0 {
		t.Fatalf("sesudah naik ada %d isi di luar Commerce (err %v)", other, err)
	}
	var order string
	if err := tx.QueryRow(ctx, `SELECT string_agg(title, ',' ORDER BY position, id) FROM timeline_notes
		WHERE title IN ('Pertama', 'Kedua')`).Scan(&order); err != nil || order != "Pertama,Kedua" {
		t.Errorf("urutan catatan sesudah naik %q, mau Pertama,Kedua (err %v)", order, err)
	}
}

// Pagar naik 000034 sama dengan 000033: dev dan produksi wajib punya tepat satu Commerce.
func TestNaik000034TanpaCommerce(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	Division(t, pool, "Marketing", true)
	raw, err := os.ReadFile("../../migrations/000034_org_timeline.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	b := string(raw)
	start, end := strings.Index(b, "DO $$"), strings.Index(b, "$$;")
	if start < 0 || end < 0 {
		t.Fatal("blok DO tidak ditemukan di 000034 up")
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
	if _, err := tx.Exec(ctx, `CREATE TEMP TABLE org_commerce_tl (id bigint NOT NULL) ON COMMIT DROP`); err != nil {
		t.Fatal(err)
	}
	_, err = tx.Exec(ctx, block)
	if err == nil || !strings.Contains(err.Error(), "tepat satu divisi bernama Commerce, ditemukan 0") {
		t.Errorf("naik tanpa Commerce: %v, mau ditolak pagar", err)
	}
}
