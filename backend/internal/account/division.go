package account

import (
	"context"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"nvm-internal/internal/audit"
	"nvm-internal/internal/db/sqlc"
)

var (
	ErrDivisionNotFound  = errors.New("divisi tidak ditemukan")
	ErrDivisionNameTaken = errors.New("nama divisi sudah dipakai")
)

func (s *Service) ListDivisions(ctx context.Context) ([]sqlc.ListDivisionsRow, error) {
	return sqlc.New(s.pool).ListDivisions(ctx)
}

func (s *Service) CreateDivision(ctx context.Context, actor Actor, name string) (int64, error) {
	name, err := cleanDivisionName(name)
	if err != nil {
		return 0, err
	}
	var id int64
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		id, err = q.CreateDivision(ctx, name)
		if isUniqueViolation(err) {
			return ErrDivisionNameTaken
		}
		if err != nil {
			return err
		}
		return recordDivision(ctx, q, actor, "division_created", id, nil, map[string]any{"name": name})
	})
	return id, err
}

func (s *Service) RenameDivision(ctx context.Context, actor Actor, id int64, name string) error {
	name, err := cleanDivisionName(name)
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		d, err := getDivisionForUpdate(ctx, q, id)
		if err != nil {
			return err
		}
		if d.Name == name {
			return nil
		}
		err = q.RenameDivision(ctx, sqlc.RenameDivisionParams{ID: id, Name: name})
		if isUniqueViolation(err) {
			return ErrDivisionNameTaken
		}
		if err != nil {
			return err
		}
		return recordDivision(ctx, q, actor, "division_renamed", id,
			map[string]any{"name": d.Name}, map[string]any{"name": name})
	})
}

// SetDivisionActive tidak menyentuh akun di divisi itu: akun lama tetap di divisinya,
// hanya divisi nonaktif yang tidak bisa dipilih untuk akun baru atau perpindahan divisi.
// errDireksiDivisionFixed: divisi Direksi selalu aktif; namanya tetap boleh diganti.
var errDireksiDivisionFixed = invalid("Divisi Direksi tidak bisa dinonaktifkan atau dihapus. Namanya tetap bisa diganti.")

func (s *Service) SetDivisionActive(ctx context.Context, actor Actor, id int64, active bool) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		d, err := getDivisionForUpdate(ctx, q, id)
		if err != nil {
			return err
		}
		if d.IsActive == active {
			return nil
		}
		// Revisi 73 jawaban c11: akun Direksi selalu di divisi Direksi (CHECK divisions_direksi_active).
		if d.IsDireksi {
			return errDireksiDivisionFixed
		}
		// O5: divisi nonaktif tidak punya papan divisi dan tidak bisa dipilih, jadi anggotanya yang masih aktif
		// dipindah atau dinonaktifkan dulu (jawaban 10).
		if !active {
			n, err := q.CountActiveDivisionUsers(ctx, id)
			if err != nil {
				return err
			}
			if n > 0 {
				return invalid(fmt.Sprintf("Divisi %s masih punya %d akun aktif. Pindahkan atau nonaktifkan akunnya dulu di halaman Pengguna.", d.Name, n))
			}
		}
		if err := q.SetDivisionActive(ctx, sqlc.SetDivisionActiveParams{ID: id, IsActive: active}); err != nil {
			return err
		}
		action := "division_activated"
		if !active {
			action = "division_deactivated"
		}
		return recordDivision(ctx, q, actor, action, id, nil, nil)
	})
}

// DeleteDivision menandai divisi nonaktif sebagai dihapus (revisi 66). Label milik divisi itu ikut dihapus; papan
// divisinya di Whiteboard tidak disentuh, hanya tersembunyi lewat division_deleted di query papan.
func (s *Service) DeleteDivision(ctx context.Context, actor Actor, id int64, confirm string) error {
	if actor.Service {
		return ErrServiceNoDelete
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		d, err := getDivisionForUpdate(ctx, q, id)
		if err != nil {
			return err
		}
		if d.IsDireksi {
			return errDireksiDivisionFixed
		}
		if d.IsActive {
			return invalid("Nonaktifkan divisi ini dulu sebelum menghapusnya.")
		}
		if strings.TrimSpace(confirm) != d.Name {
			return invalidField("confirm", "Ketik nama divisi "+d.Name+" persis untuk menghapus.")
		}
		checks := []struct {
			count func(context.Context, int64) (int32, error)
			msg   string
		}{
			{q.CountDivisionAccounts, "Divisi ini masih punya %d akun. Pindahkan atau hapus akunnya dulu di halaman Pengguna."},
			// Task yang masih berjalan akan tertinggal di divisi yang tidak muncul di filter mana pun.
			{q.CountDivisionOpenTasks, "Divisi ini masih punya %d task yang belum Completed."},
			{q.CountDivisionRunningSeries, "Divisi ini masih punya %d task berulang yang berjalan. Hentikan pengulangannya dulu."},
		}
		for _, c := range checks {
			n, err := c.count(ctx, id)
			if err != nil {
				return err
			}
			if n > 0 {
				return invalid(fmt.Sprintf(c.msg, n))
			}
		}
		by := pgtype.Int8{Int64: actor.ID, Valid: true}
		if err := q.MarkDivisionDeleted(ctx, sqlc.MarkDivisionDeletedParams{ID: id, ActorID: by}); err != nil {
			return err
		}
		labels, err := q.MarkDivisionLabelsDeleted(ctx, sqlc.MarkDivisionLabelsDeletedParams{ID: pgtype.Int8{Int64: id, Valid: true}, ActorID: by})
		if err != nil {
			return err
		}
		for _, l := range labels {
			if err := audit.Record(ctx, q, audit.Entry{
				ActorID: &actor.ID, Action: "label_deleted", Entity: "label", EntityID: strconv.FormatInt(l.ID, 10), IP: actor.IP,
				Old: map[string]any{"name": l.RawName, "color": l.Color, "division_id": id},
				New: map[string]any{"with_division": true},
			}); err != nil {
				return err
			}
		}
		return recordDivision(ctx, q, actor, "division_deleted", id, map[string]any{"name": d.Name}, nil)
	})
}

func cleanDivisionName(name string) (string, error) {
	name = strings.TrimSpace(name)
	if name == "" {
		return "", invalid("Nama divisi wajib diisi.")
	}
	if utf8.RuneCountInString(name) > 50 {
		return "", invalid("Nama divisi maksimal 50 karakter.")
	}
	if HasDeletedMark(name) {
		return "", invalid(DeletedMarkMessage)
	}
	return name, nil
}

func getDivisionForUpdate(ctx context.Context, q *sqlc.Queries, id int64) (sqlc.GetDivisionForUpdateRow, error) {
	d, err := q.GetDivisionForUpdate(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return d, ErrDivisionNotFound
	}
	return d, err
}

func recordDivision(ctx context.Context, q *sqlc.Queries, actor Actor, action string, id int64, before, after map[string]any) error {
	e := audit.Entry{
		ActorID:  &actor.ID,
		Action:   action,
		Entity:   "division",
		EntityID: strconv.FormatInt(id, 10),
		IP:       actor.IP,
	}
	if before != nil {
		e.Old = before
	}
	if after != nil {
		e.New = after
	}
	return audit.Record(ctx, q, e)
}
