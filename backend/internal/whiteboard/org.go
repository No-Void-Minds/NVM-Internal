package whiteboard

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"nvm-internal/internal/access"
	"nvm-internal/internal/apperr"
	"nvm-internal/internal/db/sqlc"
)

// Revisi 63 O4 (docs/organisasi.md bagian 3): semua orang melihat semua papan. Papan bersama (Hub NVM dan papan
// yang dibuat langsung di Hub, division_id NULL) diubah semua kecuali Admin; papan divisi dan isinya diubah anggota
// divisinya, Direksi, dan akun layanan. Aturannya access.CanModify, jadi sama dengan modul lain.

// ForbiddenError: pelaku boleh melihat papan tetapi tidak mengubahnya. Message ditampilkan ke pengguna.
type ForbiddenError struct{ Message string }

func (e *ForbiddenError) Error() string { return e.Message }

const (
	msgAdminReadOnly = "Admin hanya bisa melihat Whiteboard, tidak bisa mengubahnya."
	msgOtherDivision = "Kamu hanya bisa melihat papan divisi ini."
)

// ErrHomeFixed: papan divisi selalu ada satu per divisi dan judulnya mengikuti nama divisi.
var ErrHomeFixed = apperr.Invalid("Papan divisi tidak bisa dihapus, dipindah, atau diganti namanya. Nama papan mengikuti nama divisinya.")

// ReadOnlyMessage: pesan untuk pesan tulis yang ditolak di hub, sama dengan REST.
func ReadOnlyMessage(s access.Subject) string {
	if s.Role == access.RoleAdmin {
		return msgAdminReadOnly
	}
	return msgOtherDivision
}

func readOnly(a Actor) error { return &ForbiddenError{Message: ReadOnlyMessage(a.Sub)} }

func divisionOf(v pgtype.Int8) *int64 {
	if !v.Valid {
		return nil
	}
	d := v.Int64
	return &d
}

// mayWrite: hak ubah satu papan hidup.
func mayWrite(ctx context.Context, q *sqlc.Queries, a Actor, id pgtype.UUID) error {
	sc, err := q.GetWbBoardScope(ctx, id)
	if err != nil {
		return notFound(err)
	}
	if !access.CanModify(a.Sub, divisionOf(sc.DivisionID)) {
		return readOnly(a)
	}
	return nil
}

// writeBoard: boardID untuk aksi tulis; papan yang tidak boleh diubah pelaku ditolak 403.
func (s *Service) writeBoard(ctx context.Context, a Actor, text string) (pgtype.UUID, error) {
	id, err := s.boardID(ctx, a, text)
	if err != nil {
		return id, err
	}
	return id, mayWrite(ctx, sqlc.New(s.pool), a, id)
}

// CanWrite untuk can_write di jawaban papan dan hak tulis klien hub di papan yang dibukanya.
func (s *Service) CanWrite(ctx context.Context, a Actor, key string) (bool, error) {
	_, err := s.writeBoard(ctx, a, key)
	var fe *ForbiddenError
	if errors.As(err, &fe) {
		return false, nil
	}
	return err == nil, err
}

// moderates: menghapus komentar orang lain. Di papan divisi pemimpin divisinya (Manajer dan SPV divisi itu,
// Direksi, akun layanan); di papan bersama Manajer dan SPV divisi mana pun juga, seperti Manajer sebelum O4.
func moderates(ctx context.Context, q *sqlc.Queries, a Actor, board pgtype.UUID) (bool, error) {
	sc, err := q.GetWbBoardScope(ctx, board)
	if err != nil {
		return false, notFound(err)
	}
	if d := divisionOf(sc.DivisionID); d != nil {
		return access.CanLead(a.Sub, *d), nil
	}
	r := a.Sub.Role
	return r == access.RoleDireksi || r == access.RoleManager || r == access.RoleSPV || a.Sub.Service, nil
}

// noHomes menolak aksi hapus dan pindah yang menyentuh papan divisi.
func noHomes(ctx context.Context, q *sqlc.Queries, refs []pgtype.UUID) error {
	if len(refs) == 0 {
		return nil
	}
	n, err := q.CountWbHomes(ctx, refs)
	if err != nil {
		return err
	}
	if n > 0 {
		return ErrHomeFixed
	}
	return nil
}

// ensureHomes membuat papan divisi yang belum ada (divisi baru, atau database tanpa papan akar saat migrasi) dan
// menyamakan judulnya dengan nama divisi. Dipanggil saat Hub dibuka; papan dibuat atas nama pembukanya. Kartu papan
// baru ditaruh di bawah isi Hub supaya tidak menimpa kartu yang ada.
func (s *Service) ensureHomes(ctx context.Context, a Actor, root pgtype.UUID) error {
	q := sqlc.New(s.pool)
	missing, err := q.ListWbMissingHomes(ctx)
	if err != nil {
		return err
	}
	if len(missing) == 0 {
		_, err := q.SyncWbHomeTitles(ctx)
		return err
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		seq, err := q.BumpWbBoardSeq(ctx, root)
		if err != nil {
			return notFound(err)
		}
		bounds, err := q.ListWbCardBounds(ctx, root)
		if err != nil {
			return err
		}
		bottom, err := q.WbCardsBottom(ctx, root)
		if err != nil {
			return err
		}
		y := 0.0
		if bounds.N > 0 {
			y = bottom + 80
		}
		for i, d := range missing {
			home, err := q.InsertWbHome(ctx, sqlc.InsertWbHomeParams{ParentID: root, Title: d.Name, ActorID: a.ID,
				DivisionID: pgtype.Int8{Int64: d.ID, Valid: true}})
			if errors.Is(err, pgx.ErrNoRows) {
				// Pembuka Hub lain sudah membuatnya lebih dulu.
				continue
			}
			if err != nil {
				return err
			}
			var cardID pgtype.UUID
			if err := cardID.Scan(newUUIDString()); err != nil {
				return err
			}
			if err := q.InsertWbCard(ctx, sqlc.InsertWbCardParams{ID: cardID, BoardID: root, Kind: KindBoard,
				RefBoardID: home, X: float64(i%4) * 240, Y: y + float64(i/4)*160, W: 200, H: 120, Content: []byte(`{}`),
				Plain: d.Name, Seq: seq, ActorID: a.ID, Style: []byte(`{}`), GroupIds: []pgtype.UUID{}}); err != nil {
				return err
			}
		}
		_, err = q.SyncWbHomeTitles(ctx)
		return err
	})
}

// CanModerate untuk can_moderate di daftar komentar: menghapus komentar orang lain di papan yang boleh diubah.
func (s *Service) CanModerate(ctx context.Context, a Actor, key string) (bool, error) {
	id, err := s.writeBoard(ctx, a, key)
	var fe *ForbiddenError
	if errors.As(err, &fe) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return moderates(ctx, sqlc.New(s.pool), a, id)
}
