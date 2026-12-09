package testdb

import (
	"context"
	"os"
	"strings"
	"testing"
)

// Revisi 63 O2: turun 000033 mengembalikan divisi lama task dari cadangan dan membuang kolom divisi seri dan
// aktivitas. Dijalankan di transaksi yang di-rollback; sesudahnya skema 000033 harus utuh lagi.
// Turun 000032 tidak ikut diuji di sini karena urutan migrasi turun dimulai dari 000033.
func TestTurun000033(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	commerce := Division(t, pool, "Commerce", true)
	marketing := Division(t, pool, "Marketing", true)
	staf := User(t, pool, "staf.t", "staff", commerce, true)
	if _, err := pool.Exec(ctx, `INSERT INTO tasks (id, title, division_id, requested_by, urgency)
		VALUES ('T-0001', 'Lama', $1, $2, 'low'), ('T-0002', 'Baru', $1, $2, 'low')`, commerce, staf); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `INSERT INTO daily_activities (user_id, activity_date, slot, activity, updated_by, division_id)
		VALUES ($1, '2026-12-01', 1, 'Isi', $1, $2)`, staf, commerce); err != nil {
		t.Fatal(err)
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer func() { _ = tx.Rollback(ctx) }()
	if _, err := tx.Exec(ctx, `DELETE FROM org_migration_backup WHERE tbl = 'tasks'`); err != nil {
		t.Fatal(err)
	}
	// T-0001 dipindah migrasi naik dari Marketing; T-0002 dibuat sesudahnya dan tidak punya cadangan.
	if _, err := tx.Exec(ctx, `INSERT INTO org_migration_backup (tbl, row_id, col, old)
		VALUES ('tasks', 'T-0001', 'division_id', $1::bigint::text)`, marketing); err != nil {
		t.Fatal(err)
	}
	if _, err := tx.Exec(ctx, downSQL(t, "000033_org_tasks_activity.down.sql")); err != nil {
		t.Fatalf("turun 000033: %v", err)
	}
	for id, want := range map[string]int64{"T-0001": marketing, "T-0002": commerce} {
		var got int64
		if err := tx.QueryRow(ctx, `SELECT division_id FROM tasks WHERE id = $1`, id).Scan(&got); err != nil || got != want {
			t.Errorf("divisi %s sesudah turun %d, mau %d (err %v)", id, got, want, err)
		}
	}
	var cols, backups int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM information_schema.columns
		WHERE column_name = 'division_id' AND table_name IN ('task_series', 'daily_activities')`).Scan(&cols); err != nil {
		t.Fatal(err)
	}
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM org_migration_backup WHERE tbl = 'tasks'`).Scan(&backups); err != nil {
		t.Fatal(err)
	}
	if cols != 0 || backups != 0 {
		t.Errorf("sesudah turun: %d kolom division_id tersisa, %d cadangan task tersisa; mau 0 dan 0", cols, backups)
	}
	if err := tx.Rollback(ctx); err != nil {
		t.Fatal(err)
	}

	var n int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM daily_activities WHERE division_id = $1`, commerce).Scan(&n); err != nil || n != 1 {
		t.Fatalf("sesudah rollback kolom divisi aktivitas: %d baris err %v", n, err)
	}
}

// Pagar migrasi naik: dev dan produksi wajib punya tepat satu Commerce. Isi blok DO diuji dengan nama database
// palsu lewat penggantian teks, karena current_database() di test selalu berakhiran _test.
func TestNaik000033TanpaCommerce(t *testing.T) {
	pool := Pool(t)
	ctx := context.Background()
	Division(t, pool, "Marketing", true)
	raw, err := os.ReadFile("../../migrations/000033_org_tasks_activity.up.sql")
	if err != nil {
		t.Fatal(err)
	}
	b := string(raw)
	start, end := strings.Index(b, "DO $$"), strings.Index(b, "$$;")
	if start < 0 || end < 0 {
		t.Fatal("blok DO tidak ditemukan di 000033 up")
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
	if _, err := tx.Exec(ctx, `CREATE TEMP TABLE org_commerce (id bigint NOT NULL) ON COMMIT DROP`); err != nil {
		t.Fatal(err)
	}
	_, err = tx.Exec(ctx, block)
	if err == nil || !strings.Contains(err.Error(), "tepat satu divisi bernama Commerce, ditemukan 0") {
		t.Errorf("naik tanpa Commerce: %v, mau ditolak pagar", err)
	}
}
