// Package panggil mengirim panggilan ke anggota divisi (revisi 69, docs/notifikasi.md bagian 13): lonceng dan push
// "Kamu dipanggil <nama>" dengan pesan opsional. Sasaran, batas kirim, notifikasi, dan audit ditulis dalam satu
// transaksi.
package panggil

import (
	"context"
	"errors"
	"fmt"
	"math"
	"net/netip"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"nvm-internal/internal/access"
	"nvm-internal/internal/apperr"
	"nvm-internal/internal/audit"
	"nvm-internal/internal/db/sqlc"
)

const (
	MaxMessage = 200
	// Jeda minimum per orang dan untuk "Semua anggota divisi", per pemanggil.
	PersonGap   = time.Minute
	EveryoneGap = 5 * time.Minute
)

// ForbiddenError: pelaku tidak boleh memanggil (akun layanan, divisi lain). Message ditampilkan ke pengguna.
type ForbiddenError struct{ Message string }

func (e *ForbiddenError) Error() string { return e.Message }

// LimitError: kena batas kirim; jawabannya 429 dengan RetryAfter detik.
type LimitError struct {
	Message    string
	RetryAfter int
}

func (e *LimitError) Error() string { return e.Message }

var ErrNoDivision = errors.New("panggil: divisi tidak ditemukan")

type Actor struct {
	Sub access.Subject
	IP  *netip.Addr
}

// pickDivision: Direksi, Sekretaris, dan Admin memilih divisi (revisi 73 jawaban c8); yang lain selalu divisinya
// sendiri. Sejak revisi 78 Direksi dan Sekretaris hanya divisinya dan divisi di daftar lihatnya (e5).
func (a Actor) pickDivision() bool {
	return access.IsDireksi(a.Sub) || (a.Sub.Role == access.RoleAdmin && !a.Sub.Service)
}

type Service struct{ pool *pgxpool.Pool }

func NewService(pool *pgxpool.Pool) *Service { return &Service{pool: pool} }

type Person struct {
	ID       int64   `json:"id"`
	Name     string  `json:"name"`
	Username string  `json:"username"`
	Role     string  `json:"role"`
	AvatarID *string `json:"avatar_id"`
}

// division menentukan divisi sasaran. requested nil berarti divisi sendiri.
func (s *Service) division(ctx context.Context, q *sqlc.Queries, a Actor, requested *int64) (int64, error) {
	if a.Sub.Service {
		return 0, &ForbiddenError{Message: "Akun layanan tidak bisa memanggil."}
	}
	if !a.pickDivision() {
		if a.Sub.Division == nil {
			return 0, &ForbiddenError{Message: "Akunmu belum punya divisi, jadi belum bisa memanggil."}
		}
		if requested != nil && *requested != *a.Sub.Division {
			return 0, &ForbiddenError{Message: "Kamu hanya bisa memanggil anggota divisimu sendiri."}
		}
		return *a.Sub.Division, nil
	}
	if requested == nil {
		// Direksi berdivisi sejak revisi 73, jadi tanpa pilihan memanggil sesama Direksi.
		if a.Sub.Division != nil {
			return *a.Sub.Division, nil
		}
		return 0, apperr.Invalid("Pilih divisi yang dipanggil.")
	}
	if access.IsDireksi(a.Sub) && (a.Sub.Division == nil || *requested != *a.Sub.Division) &&
		!slices.Contains(a.Sub.Sees, *requested) {
		return 0, &ForbiddenError{Message: "Kamu hanya bisa memanggil divisimu dan divisi di daftar lihat divisi direksimu."}
	}
	active, err := q.CallDivisionActive(ctx, *requested)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && !active) {
		return 0, ErrNoDivision
	}
	if err != nil {
		return 0, err
	}
	return *requested, nil
}

func pgInt8(v int64) pgtype.Int8 { return pgtype.Int8{Int64: v, Valid: true} }

func uuidString(u pgtype.UUID) *string {
	if !u.Valid {
		return nil
	}
	v := u.String()
	return &v
}

// TargetList: PickDivision true untuk Direksi dan Admin, yang memilih divisi dulu; tanpa divisi, People kosong.
type TargetList struct {
	PickDivision bool     `json:"pick_division"`
	DivisionID   *int64   `json:"division_id"`
	People       []Person `json:"people"`
	// Divisions (revisi 78 e5): divisi yang boleh dipilih Direksi dan Sekretaris, yaitu divisinya dan daftar lihat.
	// Kosong untuk Admin, yang memilih semua divisi aktif.
	Divisions []int64 `json:"divisions,omitempty"`
}

// Targets: orang yang bisa dipanggil pelaku di divisi itu.
func (s *Service) Targets(ctx context.Context, a Actor, division *int64) (TargetList, error) {
	out := TargetList{PickDivision: a.pickDivision(), People: []Person{}}
	if access.IsDireksi(a.Sub) && a.Sub.Division != nil {
		out.Divisions = append([]int64{*a.Sub.Division}, a.Sub.Sees...)
	}
	if out.PickDivision && division == nil && !a.Sub.Service {
		return out, nil
	}
	q := sqlc.New(s.pool)
	div, err := s.division(ctx, q, a, division)
	if err != nil {
		return out, err
	}
	rows, err := q.CallTargets(ctx, sqlc.CallTargetsParams{DivisionID: pgInt8(div), CallerID: a.Sub.ID})
	if err != nil {
		return out, err
	}
	out.DivisionID = &div
	for _, r := range rows {
		out.People = append(out.People, Person{ID: r.ID, Name: r.Name, Username: r.Username, Role: r.Role, AvatarID: uuidString(r.AvatarID)})
	}
	return out, nil
}

type Input struct {
	Division *int64
	UserIDs  []int64
	Everyone bool
	Message  string
}

type Result struct {
	Sent  int      `json:"sent"`
	Names []string `json:"names"`
}

func (s *Service) Call(ctx context.Context, a Actor, in Input) (Result, error) {
	msg := strings.TrimSpace(in.Message)
	if utf8.RuneCountInString(msg) > MaxMessage {
		return Result{}, apperr.Invalid(fmt.Sprintf("Pesan paling banyak %d karakter.", MaxMessage))
	}
	if in.Everyone == (len(in.UserIDs) > 0) {
		return Result{}, apperr.Invalid("Pilih orang yang dipanggil, atau Semua anggota divisi.")
	}
	if slices.Contains(in.UserIDs, a.Sub.ID) {
		return Result{}, apperr.Invalid("Kamu tidak bisa memanggil dirimu sendiri.")
	}
	var res Result
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		div, err := s.division(ctx, q, a, in.Division)
		if err != nil {
			return err
		}
		if err := q.LockCaller(ctx, int32(a.Sub.ID)); err != nil {
			return err
		}
		people, err := q.CallTargets(ctx, sqlc.CallTargetsParams{DivisionID: pgInt8(div), CallerID: a.Sub.ID})
		if err != nil {
			return err
		}
		names := map[int64]string{}
		for _, p := range people {
			names[p.ID] = p.Name
		}
		ids := slices.Compact(slices.Sorted(slices.Values(in.UserIDs)))
		if in.Everyone {
			if len(people) == 0 {
				return apperr.Invalid("Belum ada anggota lain di divisi ini yang bisa dipanggil.")
			}
			last, err := q.LastEveryoneCall(ctx, a.Sub.ID)
			if err != nil {
				return err
			}
			if last.Valid {
				wait := waitSeconds(last.Time, EveryoneGap)
				return &LimitError{RetryAfter: wait, Message: fmt.Sprintf(
					"Kamu baru memanggil semua anggota divisi. Panggil semua lagi %s.", inTime(wait))}
			}
			ids = ids[:0]
			for _, p := range people {
				ids = append(ids, p.ID)
			}
		} else {
			for _, id := range ids {
				if _, ok := names[id]; !ok {
					return apperr.Invalid("Ada orang yang tidak bisa dipanggil: bukan anggota divisi ini, nonaktif, atau akun layanan.")
				}
			}
			recent, err := q.RecentCallTargets(ctx, sqlc.RecentCallTargetsParams{CallerID: a.Sub.ID, UserIds: ids})
			if err != nil {
				return err
			}
			if len(recent) > 0 {
				wait := 0
				who := make([]string, len(recent))
				for i, r := range recent {
					who[i] = r.Name
					wait = max(wait, waitSeconds(r.CalledAt.Time, PersonGap))
				}
				return &LimitError{RetryAfter: wait, Message: fmt.Sprintf(
					"%s baru saja kamu panggil. Panggil lagi %s.", strings.Join(who, ", "), inTime(wait))}
			}
		}
		call, err := q.InsertCall(ctx, sqlc.InsertCallParams{CallerID: a.Sub.ID, DivisionID: div, Everyone: in.Everyone, Message: msg})
		if err != nil {
			return err
		}
		sent, err := q.InsertCallNotifications(ctx, sqlc.InsertCallNotificationsParams{
			CallID: pgInt8(call.ID), CallerID: pgInt8(a.Sub.ID), UserIds: ids, DivisionID: pgInt8(div),
		})
		if err != nil {
			return err
		}
		res = Result{Sent: len(sent), Names: make([]string, len(sent))}
		for i, id := range sent {
			res.Names[i] = names[id]
		}
		return audit.Record(ctx, q, audit.Entry{
			ActorID: &a.Sub.ID, Action: "call_sent", Entity: "division", EntityID: strconv.FormatInt(div, 10), IP: a.IP,
			New: map[string]any{"call_id": call.ID, "everyone": in.Everyone, "to": sent, "message": msg},
		})
	})
	return res, err
}

// waitSeconds: sisa jeda dihitung dari waktu database, dibulatkan ke atas supaya klien tidak mencoba terlalu cepat.
func waitSeconds(at time.Time, gap time.Duration) int {
	return max(1, int(math.Ceil(time.Until(at.Add(gap)).Seconds())))
}

func inTime(sec int) string {
	if sec <= 60 {
		return fmt.Sprintf("dalam %d detik", sec)
	}
	return fmt.Sprintf("dalam %d menit", (sec+59)/60)
}
