package whiteboard

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"nvm-internal/internal/access"
	"nvm-internal/internal/db/sqlc"
)

// Aturan lihat revisi 68 (docs/akses.md bagian 9) dan 73: papan divisi terlihat oleh anggotanya dan pemegang izin
// Whiteboard; Hub NVM dan papan bersama (division_id NULL) hanya oleh Admin dan akun layanan. Direksi hanya
// melihat papan divisinya, yaitu Papan Direksi.

// NoAccessError: papan yang tidak boleh dilihat. Home terisi saat yang ditolak adalah Hub, supaya pelaku langsung
// diarahkan ke papan divisinya.
type NoAccessError struct {
	Division *int64
	Home     string
}

func (e *NoAccessError) Error() string { return "whiteboard: papan tidak terlihat" }

// see: parameter query untuk daftar, pencarian, dan Tempat sampah.
func (a Actor) see() (bool, []int64) {
	return access.VisibleDivisions(a.Sub, access.KindWhiteboard, time.Now())
}

// CanSeeBoard: papan dengan division itu terlihat oleh pelaku.
func (a Actor) CanSeeBoard(division *int64) bool {
	if division == nil {
		return access.CanSeeHub(a.Sub)
	}
	return access.CanSee(a.Sub, access.KindWhiteboard, *division, time.Now())
}

// mayView dipanggil boardID, jadi semua baca dan tulis per papan (REST dan hub) melewatinya.
func (s *Service) mayView(ctx context.Context, a Actor, id pgtype.UUID) error {
	if access.SeesAll(a.Sub, access.KindWhiteboard) {
		return nil
	}
	q := sqlc.New(s.pool)
	b, err := q.GetWbBoardDivision(ctx, id)
	if err != nil {
		return notFound(err)
	}
	division := divisionOf(b.DivisionID)
	if a.CanSeeBoard(division) {
		return nil
	}
	out := &NoAccessError{Division: division}
	if b.IsRoot && a.Sub.Division != nil {
		div := pgtype.Int8{Int64: *a.Sub.Division, Valid: true}
		home, err := q.GetWbHome(ctx, div)
		if errors.Is(err, pgx.ErrNoRows) {
			// Papan divisi dibuat saat Hub dibuka, dan sejak revisi 68 orang divisi baru tidak membuka Hub; buat di sini.
			if err := s.ensureHomes(ctx, a, id); err != nil {
				return err
			}
			home, err = q.GetWbHome(ctx, div)
		}
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		out.Home = idString(home)
	}
	return out
}

// visibleCrumbs membuang bagian breadcrumb yang tidak terlihat (Hub untuk yang bukan Admin), jadi jalurnya mulai dari
// papan divisi dan tidak menautkan ke Hub.
func (s *Service) visibleCrumbs(ctx context.Context, a Actor, crumbs []Crumb) ([]Crumb, error) {
	if access.SeesAll(a.Sub, access.KindWhiteboard) || len(crumbs) == 0 {
		return crumbs, nil
	}
	ids := make([]pgtype.UUID, 0, len(crumbs))
	for _, c := range crumbs {
		id, err := ParseID(c.ID)
		if err != nil {
			return nil, err
		}
		ids = append(ids, id)
	}
	rows, err := sqlc.New(s.pool).ListWbBoardDivisions(ctx, ids)
	if err != nil {
		return nil, err
	}
	div := make(map[string]*int64, len(rows))
	for _, r := range rows {
		div[idString(r.ID)] = divisionOf(r.DivisionID)
	}
	out := make([]Crumb, 0, len(crumbs))
	for _, c := range crumbs {
		if a.CanSeeBoard(div[c.ID]) {
			out = append(out, c)
		}
	}
	return out, nil
}

// boardDivision: divisi papan (nil untuk Hub dan papan bersama), dicatat hub saat join.
func (s *Service) boardDivision(ctx context.Context, id string) (*int64, error) {
	uid, err := ParseID(id)
	if err != nil {
		return nil, err
	}
	b, err := sqlc.New(s.pool).GetWbBoardDivision(ctx, uid)
	if err != nil {
		return nil, notFound(err)
	}
	return divisionOf(b.DivisionID), nil
}

// HomeOption: satu baris pemilih "Papan divisi lain". BoardID kosong bila belum boleh dilihat, jadi frontend
// membuka popup minta akses alih-alih papan.
type HomeOption struct {
	DivisionID int64   `json:"division_id"`
	Name       string  `json:"name"`
	BoardID    *string `json:"board_id"`
}

func (s *Service) Homes(ctx context.Context, a Actor) ([]HomeOption, error) {
	root, err := s.rootID(ctx, a)
	if err != nil {
		return nil, err
	}
	// Divisi baru belum punya papan sampai ada yang membuka Hub atau papan divisinya.
	if err := s.ensureHomes(ctx, a, root); err != nil {
		return nil, err
	}
	rows, err := sqlc.New(s.pool).ListWbHomes(ctx)
	if err != nil {
		return nil, err
	}
	out := make([]HomeOption, 0, len(rows))
	for _, r := range rows {
		// Papan yang belum terlihat hanya ditawarkan bila izin Whiteboard-nya bisa diminta: divisi direksi bukan tujuan
		// akses, dan Direksi serta Sekretaris tidak meminta Whiteboard (revisi 73 dan 78 e4).
		if !a.CanSeeBoard(&r.DivisionID) && (r.IsDireksi || access.IsDireksi(a.Sub) || !access.CanAskAccess(a.Sub)) {
			continue
		}
		o := HomeOption{DivisionID: r.DivisionID, Name: r.Name}
		if a.CanSeeBoard(&r.DivisionID) {
			id := idString(r.BoardID)
			o.BoardID = &id
		}
		out = append(out, o)
	}
	return out, nil
}
