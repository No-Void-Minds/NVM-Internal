// Package testdb menyiapkan database untuk test yang butuh PostgreSQL sungguhan.
package testdb

import (
	"context"
	"os"
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

// Password dipakai semua akun buatan helper ini.
const Password = "password-uji-benar"

// lockKey adalah nomor advisory lock bersama untuk semua test database.
const lockKey = 7_242_026

// Pool membuka TEST_DATABASE_URL dan mengosongkan semua tabel. Test dilewati bila variabel itu kosong.
// Jangan arahkan ke database dev.
func Pool(t *testing.T) *pgxpool.Pool {
	t.Helper()
	url := os.Getenv("TEST_DATABASE_URL")
	if url == "" {
		t.Skip("TEST_DATABASE_URL kosong, test database dilewati")
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, url)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pool.Close)

	// go test menjalankan beberapa package sekaligus, dan semuanya memakai database yang sama.
	// Kunci ini membuat test database mengantre, supaya TRUNCATE tidak mengenai transaksi test lain.
	conn, err := pool.Acquire(ctx)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock($1)`, lockKey); err != nil {
		conn.Release()
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = conn.Exec(context.Background(), `SELECT pg_advisory_unlock($1)`, lockKey)
		conn.Release()
	})

	// Tabel Drive tidak punya FK ke users atau tasks, jadi CASCADE tidak mengosongkannya. Tanpa disebut di sini,
	// catatan drive_exports dari run sebelumnya membuat lampiran dengan id yang sama dianggap sudah terunggah.
	// Tabel Whiteboard ikut kosong lewat CASCADE dari users, tetapi disebut supaya jelas.
	if _, err := pool.Exec(ctx, `TRUNCATE audit_logs, task_attachments, task_labels, task_assignees, tasks, labels, users, divisions,
		drive_exports, drive_folders, drive_export_runs, wb_activity, wb_comments, wb_connectors, wb_cards, wb_boards,
		wb_link_previews, wb_files, notifications, task_requests, push_subscriptions, notification_settings,
		access_requests, pic_borrows, calls
		RESTART IDENTITY CASCADE`); err != nil {
		t.Fatal(err)
	}
	if _, err := pool.Exec(ctx, `SELECT setval('task_number_seq', 1, false)`); err != nil {
		t.Fatal(err)
	}
	return pool
}

func Division(t *testing.T, pool *pgxpool.Pool, name string, active bool) int64 {
	t.Helper()
	var id int64
	if err := pool.QueryRow(context.Background(),
		`INSERT INTO divisions (raw_name, is_active) VALUES ($1, $2) RETURNING id`, name, active,
	).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

// DireksiDivision: divisi khusus Direksi (revisi 73), dibuat bila belum ada karena Pool mengosongkan divisions.
func DireksiDivision(t *testing.T, pool *pgxpool.Pool) int64 {
	t.Helper()
	var id int64
	if err := pool.QueryRow(context.Background(), `
		WITH ins AS (
			INSERT INTO divisions (raw_name, is_direksi) SELECT 'Direksi', true
			WHERE NOT EXISTS (SELECT 1 FROM divisions WHERE is_direksi) RETURNING id)
		SELECT id FROM ins UNION ALL SELECT id FROM divisions WHERE is_direksi`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}

// User membuat akun dengan Password. bcrypt.MinCost dipakai supaya test cepat; kekuatan hash tidak diuji di sini.
// Admin disimpan tanpa divisi dan Direksi di divisi Direksi (revisi 73, CHECK users_division_by_role dan trigger
// users_direksi_division); divisionID diabaikan untuk keduanya.
func User(t *testing.T, pool *pgxpool.Pool, username, role string, divisionID int64, active bool) int64 {
	t.Helper()
	hash, err := bcrypt.GenerateFromPassword([]byte(Password), bcrypt.MinCost)
	if err != nil {
		t.Fatal(err)
	}
	if role == "direksi" {
		divisionID = DireksiDivision(t, pool)
	}
	var id int64
	if err := pool.QueryRow(context.Background(), `
		INSERT INTO users (raw_name, username, password_hash, role, division_id, is_active, must_change_password)
		VALUES ($1, $1, $2, $3::varchar, CASE WHEN $3::varchar = 'admin' THEN NULL ELSE $4::bigint END, $5, false)
		RETURNING id`, username, string(hash), role, divisionID, active,
	).Scan(&id); err != nil {
		t.Fatal(err)
	}
	return id
}
