package whiteboard

import (
	"context"
	"fmt"
	"regexp"
	"slices"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgtype"

	"nvm-internal/internal/access"
	"nvm-internal/internal/apperr"
	"nvm-internal/internal/db/sqlc"
)

// Revisi 81: sebutan di komentar disimpan di body sebagai <@id pengguna>, jadi ganti nama tidak merusaknya. Nama
// terkini ditempelkan saat komentar dibaca.

const MaxMentions = 20

// NotifMention: jenis notifikasi "disebut di komentar"; nilainya sama dengan CHECK notifications.kind.
const NotifMention = "wb_mention"

var mentionToken = regexp.MustCompile(`<@([0-9]{1,18})>`)

// MentionPerson: satu calon di daftar @ dan satu nama di komentar.
type MentionPerson struct {
	ID       int64   `json:"id"`
	Name     string  `json:"name"`
	Username string  `json:"username"`
	AvatarID *string `json:"avatar_id"`
}

// mentionIDs: id yang disebut, tanpa duplikat, berurutan seperti di teks.
func mentionIDs(body string) []int64 {
	out := []int64{}
	for _, m := range mentionToken.FindAllStringSubmatch(body, -1) {
		id, err := strconv.ParseInt(m[1], 10, 64)
		if err == nil && !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	return out
}

// withNames mengganti token dengan @Nama untuk ringkasan Aktivitas dan notifikasi.
func withNames(body string, names map[int64]string) string {
	return mentionToken.ReplaceAllStringFunc(body, func(tok string) string {
		id, _ := strconv.ParseInt(tok[2:len(tok)-1], 10, 64)
		if n, ok := names[id]; ok {
			return "@" + n
		}
		return "@pengguna"
	})
}

func mentionNames(ctx context.Context, q *sqlc.Queries, ids []int64) (map[int64]string, error) {
	out := make(map[int64]string, len(ids))
	if len(ids) == 0 {
		return out, nil
	}
	rows, err := q.ListUserNamesByIDs(ctx, ids)
	if err != nil {
		return nil, err
	}
	for _, r := range rows {
		out[r.ID] = r.Name
	}
	return out, nil
}

// mentionPeople: akun manusia aktif yang boleh melihat papan itu menurut aturan lihat Whiteboard (revisi 68, 73,
// 78, 79). Subject dibangun seperti sesi orang itu, lalu dinilai CanSeeBoard yang sama dengan mayView.
func mentionPeople(ctx context.Context, q *sqlc.Queries, boardID pgtype.UUID) ([]MentionPerson, error) {
	b, err := q.GetWbBoardDivision(ctx, boardID)
	if err != nil {
		return nil, notFound(err)
	}
	division := divisionOf(b.DivisionID)
	rows, err := q.ListWbMentionPeople(ctx)
	if err != nil {
		return nil, err
	}
	// Izin di query sudah disaring until > now(); batasnya diberi jarak supaya tidak gugur di tengah perhitungan.
	until := time.Now().Add(time.Hour)
	out := []MentionPerson{}
	for _, r := range rows {
		sub := access.Subject{ID: r.ID, Role: r.Role, Division: divisionOf(r.DivisionID), Peers: r.DireksiPeers}
		for _, d := range r.GrantDivisions {
			sub.Grants = append(sub.Grants, access.Grant{Kind: access.KindWhiteboard, Division: d, Until: until})
		}
		if (Actor{Sub: sub}).CanSeeBoard(division) {
			out = append(out, MentionPerson{ID: r.ID, Name: r.Name, Username: r.Username, AvatarID: optID(r.AvatarID)})
		}
	}
	return out, nil
}

// MentionCandidates: daftar @ di kolom komentar, untuk siapa pun yang boleh melihat papan.
func (s *Service) MentionCandidates(ctx context.Context, actor Actor, boardText string) ([]MentionPerson, error) {
	boardID, err := s.boardID(ctx, actor, boardText)
	if err != nil {
		return nil, err
	}
	return mentionPeople(ctx, sqlc.New(s.pool), boardID)
}

// checkMentions menolak komentar dengan lebih dari 20 sebutan atau dengan orang yang tidak boleh disebut. Hanya id di
// fresh yang dicek aksesnya: sebutan lama di komentar yang diubah tidak menghalangi penulisnya.
func checkMentions(ctx context.Context, q *sqlc.Queries, boardID pgtype.UUID, all, fresh []int64) error {
	if len(all) > MaxMentions {
		return apperr.Invalid(fmt.Sprintf("Satu komentar paling banyak menyebut %d orang.", MaxMentions))
	}
	if len(fresh) == 0 {
		return nil
	}
	people, err := mentionPeople(ctx, q, boardID)
	if err != nil {
		return err
	}
	ok := make(map[int64]bool, len(people))
	for _, p := range people {
		ok[p.ID] = true
	}
	for _, id := range fresh {
		if ok[id] {
			continue
		}
		names, err := mentionNames(ctx, q, []int64{id})
		if err != nil {
			return err
		}
		if n, found := names[id]; found {
			return apperr.Invalid(n + " tidak bisa disebut: akunnya nonaktif atau tidak bisa melihat papan ini.")
		}
		return apperr.Invalid("Orang yang disebut tidak ditemukan.")
	}
	return nil
}

// notifyMentions: notifikasi "disebut di komentar" untuk id di fresh. Penyebut sendiri disaring di query.
func notifyMentions(ctx context.Context, q *sqlc.Queries, commentID pgtype.UUID, actorID int64, fresh []int64) error {
	if len(fresh) == 0 {
		return nil
	}
	return q.InsertWbMentionNotifications(ctx, sqlc.InsertWbMentionNotificationsParams{
		CommentID: commentID, ActorID: actorID, UserIds: fresh,
	})
}

// newIDs: id di next yang belum ada di prev.
func newIDs(prev, next []int64) []int64 {
	out := []int64{}
	for _, id := range next {
		if !slices.Contains(prev, id) {
			out = append(out, id)
		}
	}
	return out
}

// MentionIDs dan MentionExcerpt untuk lonceng notifikasi (paket httpapi).
func MentionIDs(body string) []int64 { return mentionIDs(body) }

func MentionExcerpt(body string, names map[int64]string) string {
	return excerpt(withNames(body, names))
}
