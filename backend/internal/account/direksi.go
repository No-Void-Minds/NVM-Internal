package account

import (
	"context"
	"errors"
	"slices"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"nvm-internal/internal/access"
	"nvm-internal/internal/db/sqlc"
)

// ErrDireksiForbidden (revisi 78): pelaku tidak berhak mengatur divisi direksi atau daftar lihatnya.
var ErrDireksiForbidden = errors.New("divisi direksi ini tidak bisa kamu atur")

// DireksiDivision: satu baris bagian "Divisi direksi" di Pengaturan.
type DireksiDivision struct {
	ID         int64   `json:"id"`
	Name       string  `json:"name"`
	IsActive   bool    `json:"is_active"`
	Direksi    int32   `json:"direksi_count"`
	Sekretaris int32   `json:"sekretaris_count"`
	Views      []int64 `json:"views"`
	CanEdit    bool    `json:"can_edit"`
}

// DireksiDivisions untuk Admin, Direksi, dan Sekretaris. Divisi direksi saling melihat (revisi 78 poin 5), jadi
// semuanya dikirim; CanEdit dari server.
func (s *Service) DireksiDivisions(ctx context.Context, actor Actor) ([]DireksiDivision, error) {
	sub := actor.subject()
	if !access.IsDireksi(sub) && !(sub.Role == access.RoleAdmin && !sub.Service) {
		return nil, ErrDireksiForbidden
	}
	q := sqlc.New(s.pool)
	rows, err := q.ListDireksiDivisions(ctx)
	if err != nil {
		return nil, err
	}
	views, err := q.ListDireksiViews(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]DireksiDivision, 0, len(rows))
	for _, r := range rows {
		d := DireksiDivision{ID: r.ID, Name: r.Name, IsActive: r.IsActive, Direksi: r.DireksiCount,
			Sekretaris: r.SekretarisCount, Views: []int64{}, CanEdit: access.CanSetDireksiViews(sub, r.ID)}
		for _, v := range views {
			if v.DireksiID == r.ID {
				d.Views = append(d.Views, v.DivisionID)
			}
		}
		out = append(out, d)
	}
	return out, nil
}

// CreateDireksiDivision (revisi 78 poin 2): hanya Admin dan Direksi. Daftar lihatnya kosong sampai diatur.
func (s *Service) CreateDireksiDivision(ctx context.Context, actor Actor, name string) (int64, error) {
	if !access.CanManageDireksiDivisions(actor.subject()) {
		return 0, ErrDireksiForbidden
	}
	name, err := cleanDivisionName(name)
	if err != nil {
		return 0, err
	}
	var id int64
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		id, err = q.CreateDireksiDivision(ctx, name)
		if isUniqueViolation(err) {
			return ErrDivisionNameTaken
		}
		if err != nil {
			return err
		}
		return recordDivision(ctx, q, actor, "direksi_division_created", id, nil, map[string]any{"name": name})
	})
	return id, err
}

// SetDireksiViews mengganti daftar divisi biasa yang boleh dilihat sebuah divisi direksi (revisi 78 poin 3). Divisi
// yang baru dimasukkan harus aktif; yang sudah ada boleh tetap walau kini nonaktif. Mengembalikan anggota Direksi dan
// Sekretaris divisi itu beserta daftar barunya, supaya koneksi realtime mereka ikut diperbarui.
func (s *Service) SetDireksiViews(ctx context.Context, actor Actor, id int64, ids []int64) ([]int64, []int64, error) {
	if !access.CanSetDireksiViews(actor.subject(), id) {
		return nil, nil, ErrDireksiForbidden
	}
	next := []int64{}
	for _, v := range ids {
		if !slices.Contains(next, v) {
			next = append(next, v)
		}
	}
	slices.Sort(next)
	var members []int64
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		d, err := getDivisionForUpdate(ctx, q, id)
		if err != nil {
			return err
		}
		if !d.IsDireksi {
			return ErrDivisionNotFound
		}
		old, err := q.LockDireksiViews(ctx, id)
		if err != nil {
			return err
		}
		added, removed := []int64{}, []int64{}
		for _, v := range next {
			if !slices.Contains(old, v) {
				added = append(added, v)
			}
		}
		for _, v := range old {
			if !slices.Contains(next, v) {
				removed = append(removed, v)
			}
		}
		if len(added) == 0 && len(removed) == 0 {
			members, err = q.ListDireksiMembers(ctx, pgtype.Int8{Int64: id, Valid: true})
			return err
		}
		if n, err := q.CountAddableViews(ctx, added); err != nil {
			return err
		} else if int(n) != len(added) {
			return invalidField("division_ids", "Hanya divisi biasa yang aktif yang bisa dimasukkan ke daftar.")
		}
		if err := q.RemoveDireksiViews(ctx, sqlc.RemoveDireksiViewsParams{ID: id, Ids: removed}); err != nil {
			return err
		}
		if err := q.AddDireksiViews(ctx, sqlc.AddDireksiViewsParams{ID: id, Ids: added,
			ActorID: pgtype.Int8{Int64: actor.ID, Valid: true}}); err != nil {
			return err
		}
		if members, err = q.ListDireksiMembers(ctx, pgtype.Int8{Int64: id, Valid: true}); err != nil {
			return err
		}
		oldNames, err := q.DivisionNamesByIDs(ctx, old)
		if err != nil {
			return err
		}
		nextNames, err := q.DivisionNamesByIDs(ctx, next)
		if err != nil {
			return err
		}
		return recordDivision(ctx, q, actor, "direksi_views_changed", id,
			map[string]any{"division_ids": old, "divisions": oldNames},
			map[string]any{"division_ids": next, "divisions": nextNames})
	})
	if err != nil {
		return nil, nil, err
	}
	return members, next, nil
}

// guardDireksiDivision: nama, status, dan hapus divisi direksi hanya oleh Admin dan Direksi (revisi 78 e2).
// Menonaktifkan dan menghapus menyisakan minimal satu divisi direksi aktif lain (poin 11).
func guardDireksiDivision(ctx context.Context, q *sqlc.Queries, actor Actor, id int64, leaving bool) error {
	if !access.CanManageDireksiDivisions(actor.subject()) {
		return ErrDireksiForbidden
	}
	if !leaving {
		return nil
	}
	n, err := q.CountOtherActiveDireksiDivisions(ctx, id)
	if err != nil {
		return err
	}
	if n == 0 {
		return invalid("Minimal satu divisi direksi aktif harus tetap ada.")
	}
	return nil
}
