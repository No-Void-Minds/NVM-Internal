// jadikan-direksi memberi peran Direksi kepada akun pertama (revisi 63, docs/organisasi.md bagian 9 nomor 1). Hanya
// Direksi yang bisa memberi peran Direksi lewat aplikasi, jadi Direksi pertama dibuat dengan perintah sekali jalan
// ini di VM. Dicatat di audit log tanpa pelaku, yang tampil sebagai "Sistem".
//
// Pemakaian: jadikan-direksi <username>
// Menampilkan ringkasan, lalu menulis hanya bila dijawab "ya". Ditolak bila akun tidak ada, nonaktif, akun layanan,
// sudah Direksi, atau sudah ada Direksi aktif (Direksi berikutnya diberikan Direksi lewat halaman Pengguna).
package main

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"

	"nvm-internal/internal/config"
	"nvm-internal/internal/db"
)

func main() {
	if len(os.Args) != 2 || strings.TrimSpace(os.Args[1]) == "" {
		fmt.Fprintln(os.Stderr, "Pemakaian: jadikan-direksi <username>")
		os.Exit(2)
	}
	if err := run(context.Background(), os.Args[1], os.Stdin, os.Stdout); err != nil {
		fmt.Fprintln(os.Stderr, "Gagal:", err)
		os.Exit(1)
	}
}

func run(ctx context.Context, username string, in io.Reader, out io.Writer) error {
	cfg, err := config.Load()
	if err != nil {
		return err
	}
	pool, err := db.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		return err
	}
	defer pool.Close()
	return promote(ctx, pool, username, in, out)
}

var errCancelled = errors.New("dibatalkan, tidak ada yang diubah")

func promote(ctx context.Context, pool *pgxpool.Pool, username string, in io.Reader, out io.Writer) error {
	username = strings.TrimSpace(username)
	return pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
		// Kunci semua Direksi aktif dulu, supaya dua perintah bersamaan tidak sama-sama menjadi "Direksi pertama".
		var existing []string
		rows, err := tx.Query(ctx, `SELECT username FROM users WHERE role = 'direksi' AND is_active ORDER BY id FOR UPDATE`)
		if err != nil {
			return err
		}
		for rows.Next() {
			var u string
			if err := rows.Scan(&u); err != nil {
				return err
			}
			existing = append(existing, u)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		if len(existing) > 0 {
			return fmt.Errorf("sudah ada Direksi aktif (%s); Direksi berikutnya diberikan Direksi lewat halaman Pengguna", strings.Join(existing, ", "))
		}

		var (
			id                  int64
			name, login, role   string
			division            *string
			divisionID          *int64
			active, service     bool
			timeline, notesFlag bool
		)
		err = tx.QueryRow(ctx, `
			SELECT u.id, u.name, u.username, u.role, d.name, u.division_id, u.is_active, u.is_service,
			       u.can_manage_timeline, u.can_manage_notes
			FROM users u LEFT JOIN divisions d ON d.id = u.division_id
			WHERE lower(u.username) = lower($1)
			FOR UPDATE OF u`, username,
		).Scan(&id, &name, &login, &role, &division, &divisionID, &active, &service, &timeline, &notesFlag)
		if errors.Is(err, pgx.ErrNoRows) {
			return fmt.Errorf("akun %q tidak ditemukan", username)
		}
		if err != nil {
			return err
		}
		switch {
		case !active:
			return fmt.Errorf("akun %s nonaktif; aktifkan dulu lewat halaman Pengguna", login)
		case service:
			return fmt.Errorf("akun %s adalah akun layanan dan tidak bisa menjadi Direksi", login)
		case role == "direksi":
			return fmt.Errorf("akun %s sudah Direksi", login)
		}

		div := "tanpa divisi"
		if division != nil {
			div = *division
		}
		fmt.Fprintf(out, "Akun      : %s (%s)\nPeran     : %s, divisi %s\nMenjadi   : Direksi, divisi direksi\n", name, login, role, div)
		if timeline || notesFlag {
			fmt.Fprintln(out, "Akses tambahan Timeline dan Notes dilepas karena Direksi sudah memilikinya dari perannya.")
		}
		fmt.Fprint(out, "Ketik ya untuk menulis: ")
		answer, _ := bufio.NewReader(in).ReadString('\n')
		if strings.TrimSpace(strings.ToLower(answer)) != "ya" {
			return errCancelled
		}

		// Revisi 73 dan 78: Direksi selalu di divisi direksi (trigger users_direksi_division). Divisi direksi bisa lebih
		// dari satu; Direksi pertama masuk yang paling lama aktif (Creative Marketing).
		var direksiDiv int64
		if err := tx.QueryRow(ctx, `SELECT id FROM divisions WHERE is_direksi AND is_active AND deleted_at IS NULL
			ORDER BY id LIMIT 1`).Scan(&direksiDiv); err != nil {
			return fmt.Errorf("divisi Direksi tidak ditemukan; jalankan migrasi 000042 dulu: %w", err)
		}
		if _, err := tx.Exec(ctx, `
			UPDATE users SET role = 'direksi', division_id = $2, can_manage_timeline = false, can_manage_notes = false
			WHERE id = $1`, id, direksiDiv); err != nil {
			return err
		}
		before, _ := json.Marshal(map[string]any{"role": role, "division_id": divisionID})
		after, _ := json.Marshal(map[string]any{"role": "direksi", "division_id": direksiDiv, "source": "jadikan-direksi"})
		if _, err := tx.Exec(ctx, `
			INSERT INTO audit_logs (action, entity, entity_id, old_value, new_value)
			VALUES ('user_updated', 'user', $1, $2, $3)`, fmt.Sprint(id), string(before), string(after)); err != nil {
			return err
		}
		fmt.Fprintf(out, "\nSelesai: %s sekarang Direksi. Tercatat di audit log dengan pelaku Sistem.\n", login)
		return nil
	})
}
