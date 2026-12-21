// Package akses mengelola permintaan izin lihat divisi lain (revisi 68, docs/akses.md bagian 5 dan 6): minta, batal,
// setujui, tolak, cabut, dan pengingat sebelum habis. Aturan siapa boleh apa ada di paket access; paket ini menulis
// barisnya, audit, dan notifikasi dalam satu transaksi.
package akses

import (
	"context"
	"errors"
	"fmt"
	"net/netip"
	"slices"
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

// MaxDays: batas tanggal pilihan sendiri (jawaban c).
const MaxDays = 90

// DailyLimit: permintaan per orang per hari kantor, supaya Manajer tidak dibanjiri notifikasi.
const DailyLimit = 20

const maxNote = 300

// Jenis notifikasi revisi 68, sama dengan CHECK notifications_kind_check di migrasi 000038 dan 000039.
const (
	NotifRequest  = "access_request"
	NotifApproved = "access_approved"
	NotifRejected = "access_rejected"
	NotifRevoked  = "access_revoked"
	NotifExpiring = "access_expiring"
)

var officeTZ = func() *time.Location {
	loc, err := time.LoadLocation("Asia/Jakarta")
	if err != nil {
		panic(err)
	}
	return loc
}()

// ForbiddenError: pelaku tidak boleh melakukan aksi ini. Message ditampilkan ke pengguna.
type ForbiddenError struct{ Message string }

func (e *ForbiddenError) Error() string { return e.Message }

var ErrNotFound = errors.New("akses: permintaan tidak ditemukan")

type Actor struct {
	Sub access.Subject
	IP  *netip.Addr
}

func (a Actor) audit() audit.Actor { return audit.Actor{ID: a.Sub.ID, IP: a.IP} }

type Service struct {
	pool *pgxpool.Pool
	now  func() time.Time
}

func NewService(pool *pgxpool.Pool) *Service { return &Service{pool: pool, now: time.Now} }

// UseClock untuk test.
func (s *Service) UseClock(now func() time.Time) { s.now = now }

var kindNames = map[access.Kind]string{
	access.KindTask: "Task", access.KindArsip: "Arsip", access.KindAktivitas: "Aktivitas",
	access.KindTimeline: "Timeline", access.KindWhiteboard: "Whiteboard",
}

// KindName: nama jenis untuk teks pengguna.
func KindName(k access.Kind) string { return kindNames[k] }

// RequestInput dari popup minta akses. Until berbentuk YYYY-MM-DD (tanggal kantor terakhir izin berlaku).
type RequestInput struct {
	Division int64
	Kinds    []access.Kind
	Until    string
	Note     string
}

// endOfDay: izin berlaku sampai akhir tanggal itu di zona kantor; disimpan sebagai awal hari berikutnya, karena
// izin berlaku selama until > now.
func endOfDay(d time.Time) time.Time {
	return time.Date(d.Year(), d.Month(), d.Day()+1, 0, 0, 0, 0, officeTZ)
}

func (s *Service) parseUntil(v string) (time.Time, error) {
	d, err := time.ParseInLocation("2006-01-02", strings.TrimSpace(v), officeTZ)
	if err != nil {
		return time.Time{}, apperr.Invalid("Pilih sampai tanggal berapa akses ini berlaku.")
	}
	today := s.now().In(officeTZ)
	today = time.Date(today.Year(), today.Month(), today.Day(), 0, 0, 0, 0, officeTZ)
	if d.Before(today) {
		return time.Time{}, apperr.Invalid("Tanggal berakhir tidak boleh sebelum hari ini.")
	}
	if d.After(today.AddDate(0, 0, MaxDays)) {
		return time.Time{}, apperr.Invalid(fmt.Sprintf("Akses paling lama %d hari dari hari ini.", MaxDays))
	}
	return endOfDay(d), nil
}

func cleanNote(v string, label string, required bool) (pgtype.Text, error) {
	v = strings.TrimSpace(v)
	if v == "" {
		if required {
			return pgtype.Text{}, apperr.Invalid(label + " wajib diisi.")
		}
		return pgtype.Text{}, nil
	}
	if utf8.RuneCountInString(v) > maxNote {
		return pgtype.Text{}, apperr.Invalid(fmt.Sprintf("%s maksimal %d karakter.", label, maxNote))
	}
	return pgtype.Text{String: v, Valid: true}, nil
}

// errDireksiTarget: divisi Direksi tidak menerima permintaan akses (revisi 73 jawaban a).
var errDireksiTarget = apperr.Invalid("Divisi Direksi tidak menerima permintaan akses.")

// Request menulis satu permintaan per jenis dalam satu transaksi dan memberi tahu penyetuju divisi tujuan.
func (s *Service) Request(ctx context.Context, a Actor, in RequestInput) ([]int64, error) {
	if !access.CanAskAccess(a.Sub) {
		return nil, &ForbiddenError{Message: "Akunmu sudah melihat semua divisi, jadi tidak perlu meminta akses."}
	}
	if *a.Sub.Division == in.Division {
		return nil, apperr.Invalid("Itu divisimu sendiri.")
	}
	if slices.Contains(a.Sub.Sees, in.Division) {
		return nil, apperr.Invalid("Divisi itu sudah ada di daftar lihat divisi direksimu.")
	}
	kinds := []access.Kind{}
	for _, k := range in.Kinds {
		if !k.Valid() {
			return nil, apperr.Invalid("Jenis akses tidak dikenal.")
		}
		// Revisi 78 e4: Aktivitas dan Whiteboard divisi biasa tetap tertutup untuk Direksi dan Sekretaris.
		if access.IsDireksi(a.Sub) && !slices.Contains(access.DireksiAskKinds, k) {
			return nil, apperr.Invalid("Direksi dan Sekretaris hanya bisa meminta akses Task, Arsip, dan Timeline.")
		}
		if !slices.Contains(kinds, k) {
			kinds = append(kinds, k)
		}
	}
	if len(kinds) == 0 {
		return nil, apperr.Invalid("Pilih minimal satu jenis yang ingin dilihat.")
	}
	until, err := s.parseUntil(in.Until)
	if err != nil {
		return nil, err
	}
	note, err := cleanNote(in.Note, "Catatan", false)
	if err != nil {
		return nil, err
	}
	var ids []int64
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		name, err := q.GetDivisionName(ctx, in.Division)
		if errors.Is(err, pgx.ErrNoRows) {
			return apperr.Invalid("Divisi tujuan tidak ditemukan.")
		}
		if err != nil {
			return err
		}
		// Revisi 73 jawaban a: isi divisi Direksi tidak dibuka lewat izin. Yang perlu diketahui semua divisi
		// diterbitkan Direksi sebagai jadwal Seluruh divisi.
		if direksi, err := q.DivisionIsDireksi(ctx, in.Division); err != nil {
			return err
		} else if direksi {
			return errDireksiTarget
		}
		local := s.now().In(officeTZ)
		since := time.Date(local.Year(), local.Month(), local.Day(), 0, 0, 0, 0, officeTZ)
		n, err := q.CountAccessRequestsToday(ctx, sqlc.CountAccessRequestsTodayParams{UserID: a.Sub.ID,
			Since: pgtype.Timestamptz{Time: since, Valid: true}})
		if err != nil {
			return err
		}
		if int(n)+len(kinds) > DailyLimit {
			return apperr.Invalid(fmt.Sprintf("Paling banyak %d permintaan akses per hari. Coba lagi besok.", DailyLimit))
		}
		approvers, err := q.AccessApprovers(ctx, in.Division)
		if err != nil {
			return err
		}
		for _, k := range kinds {
			key := sqlc.VoidStaleAccessParams{UserID: a.Sub.ID, DivisionID: in.Division, Kind: string(k), RequesterDivisionID: *a.Sub.Division}
			if err := q.VoidStaleAccess(ctx, key); err != nil {
				return err
			}
			open, err := q.OpenAccessRequest(ctx, sqlc.OpenAccessRequestParams{UserID: a.Sub.ID, DivisionID: in.Division, Kind: string(k)})
			if err == nil {
				if open.Status == "pending" {
					return apperr.Invalid(fmt.Sprintf("Permintaan %s %s masih menunggu persetujuan.", kindNames[k], name))
				}
				return apperr.Invalid(fmt.Sprintf("Kamu sudah punya akses %s %s.", kindNames[k], name))
			}
			if !errors.Is(err, pgx.ErrNoRows) {
				return err
			}
			id, err := q.InsertAccessRequest(ctx, sqlc.InsertAccessRequestParams{RequesterID: a.Sub.ID, DivisionID: in.Division,
				Kind: string(k), RequesterDivisionID: *a.Sub.Division, Until: pgtype.Timestamptz{Time: until, Valid: true}, Note: note})
			if err != nil {
				return err
			}
			if err := audit.Change(ctx, q, a.audit(), "access_requested", "access", fmt.Sprint(id), nil, map[string]any{
				"division_id": in.Division, "kind": k, "until": until.Format(time.RFC3339)}); err != nil {
				return err
			}
			if err := q.InsertAccessNotifications(ctx, sqlc.InsertAccessNotificationsParams{Kind: NotifRequest,
				AccessRequestID: id, UserIds: approvers, ActorID: opt(a.Sub.ID)}); err != nil {
				return err
			}
			ids = append(ids, id)
		}
		return nil
	})
	return ids, err
}

func opt(v int64) pgtype.Int8 { return pgtype.Int8{Int64: v, Valid: v != 0} }

// Result: pemilik permintaan, untuk pesan access_changed ke halaman yang sedang ia buka.
type Result struct{ Requester int64 }

// stillOwned: izin hanya berlaku selama peminta masih aktif di divisi tempat ia meminta.
func stillOwned(r sqlc.GetAccessRequestForUpdateRow) bool {
	return r.RequesterActive && r.RequesterDivisionNow.Valid && r.RequesterDivisionNow.Int64 == r.RequesterDivisionID
}

func (s *Service) lock(ctx context.Context, q *sqlc.Queries, id int64) (sqlc.GetAccessRequestForUpdateRow, error) {
	r, err := q.GetAccessRequestForUpdate(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return r, ErrNotFound
	}
	return r, err
}

// Decide: setujui atau tolak (alasan wajib). Cukup satu penyetuju; permintaan yang sudah diputus ditolak dengan
// pesan yang menyebut keadaannya.
func (s *Service) Decide(ctx context.Context, a Actor, id int64, approve bool, note string) (Result, error) {
	var out Result
	reject, err := cleanNote(note, "Alasan menolak", !approve)
	if err != nil {
		return out, err
	}
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		r, err := s.lock(ctx, q, id)
		if err != nil {
			return err
		}
		if !access.CanApproveAccess(a.Sub, r.DivisionID) {
			return &ForbiddenError{Message: "Hanya Manajer divisi tujuan yang bisa memutus permintaan ini."}
		}
		out.Requester = r.RequesterID
		if r.Status != "pending" {
			return apperr.Invalid("Permintaan ini sudah diputus atau dibatalkan.")
		}
		if !stillOwned(r) {
			// Halaman Akses sudah menampilkannya gugur (stateOf); barisnya ditutup saat peminta meminta lagi.
			return apperr.Invalid("Peminta sudah pindah divisi atau nonaktif, jadi permintaan ini gugur.")
		}
		status, action, kind := "approved", "access_approved", NotifApproved
		if !approve {
			status, action, kind = "rejected", "access_rejected", NotifRejected
		}
		if err := q.DecideAccessRequest(ctx, sqlc.DecideAccessRequestParams{ID: id, Status: status, ActorID: pgtype.Int8{Int64: a.Sub.ID, Valid: true},
			RejectNote: reject}); err != nil {
			return err
		}
		after := map[string]any{"division_id": r.DivisionID, "kind": r.Kind, "requester_id": r.RequesterID}
		if reject.Valid {
			after["note"] = reject.String
		}
		if err := audit.Change(ctx, q, a.audit(), action, "access", fmt.Sprint(id), nil, after); err != nil {
			return err
		}
		return q.InsertAccessNotifications(ctx, sqlc.InsertAccessNotificationsParams{Kind: kind, AccessRequestID: id,
			UserIds: []int64{r.RequesterID}, ActorID: opt(a.Sub.ID)})
	})
	return out, err
}

// Cancel: peminta membatalkan permintaan yang belum diputus.
func (s *Service) Cancel(ctx context.Context, a Actor, id int64) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		r, err := s.lock(ctx, q, id)
		if err != nil {
			return err
		}
		if r.RequesterID != a.Sub.ID {
			return ErrNotFound
		}
		if r.Status != "pending" {
			return apperr.Invalid("Permintaan ini sudah diputus, jadi tidak bisa dibatalkan.")
		}
		if err := q.EndAccessRequest(ctx, sqlc.EndAccessRequestParams{ID: id, Status: "cancelled", ActorID: opt(a.Sub.ID)}); err != nil {
			return err
		}
		return audit.Change(ctx, q, a.audit(), "access_cancelled", "access", fmt.Sprint(id), nil,
			map[string]any{"division_id": r.DivisionID, "kind": r.Kind})
	})
}

// Revoke: Manajer divisi tujuan mencabut izin yang masih berlaku, kapan saja.
func (s *Service) Revoke(ctx context.Context, a Actor, id int64) (Result, error) {
	var out Result
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		r, err := s.lock(ctx, q, id)
		if err != nil {
			return err
		}
		if !access.CanApproveAccess(a.Sub, r.DivisionID) {
			return &ForbiddenError{Message: "Hanya Manajer divisi pemilik data yang bisa mencabut akses ini."}
		}
		out.Requester = r.RequesterID
		if r.Status != "approved" || !r.Until.Time.After(s.now()) {
			return apperr.Invalid("Akses ini sudah tidak berlaku.")
		}
		if err := q.EndAccessRequest(ctx, sqlc.EndAccessRequestParams{ID: id, Status: "revoked", ActorID: opt(a.Sub.ID)}); err != nil {
			return err
		}
		if err := audit.Change(ctx, q, a.audit(), "access_revoked", "access", fmt.Sprint(id), nil,
			map[string]any{"division_id": r.DivisionID, "kind": r.Kind, "requester_id": r.RequesterID}); err != nil {
			return err
		}
		return q.InsertAccessNotifications(ctx, sqlc.InsertAccessNotificationsParams{Kind: NotifRevoked, AccessRequestID: id,
			UserIds: []int64{r.RequesterID}, ActorID: opt(a.Sub.ID)})
	})
	return out, err
}

// View: satu baris halaman Akses. State dihitung dari status, until, dan divisi peminta saat ini, supaya izin yang
// habis atau gugur tampil apa adanya tanpa job yang mengubah barisnya.
type View struct {
	ID            int64      `json:"id"`
	Requester     idName     `json:"requester"`
	RequesterRole string     `json:"requester_role"`
	FromDivision  idName     `json:"from_division"`
	Division      idName     `json:"division"`
	Kind          string     `json:"kind"`
	Until         time.Time  `json:"until"`
	Note          *string    `json:"note"`
	State         string     `json:"state"`
	DecidedBy     *string    `json:"decided_by"`
	DecidedAt     *time.Time `json:"decided_at"`
	RejectNote    *string    `json:"reject_note"`
	EndedBy       *string    `json:"ended_by"`
	EndedAt       *time.Time `json:"ended_at"`
	CreatedAt     time.Time  `json:"created_at"`
	CanCancel     bool       `json:"can_cancel"`
	CanDecide     bool       `json:"can_decide"`
	CanRevoke     bool       `json:"can_revoke"`
}

type idName struct {
	ID   int64  `json:"id"`
	Name string `json:"name"`
}

func textPtr(t pgtype.Text) *string {
	if !t.Valid {
		return nil
	}
	return &t.String
}

func timePtr(t pgtype.Timestamptz) *time.Time {
	if !t.Valid {
		return nil
	}
	return &t.Time
}

// stateOf: pending, active, expired, rejected, cancelled, revoked, void.
func stateOf(r sqlc.ListAccessRequestsRow, now time.Time) string {
	owned := r.RequesterActive && r.RequesterDivisionNow.Valid && r.RequesterDivisionNow.Int64 == r.RequesterDivisionID
	switch r.Status {
	case "approved":
		if !owned {
			return "void"
		}
		if !r.Until.Time.After(now) {
			return "expired"
		}
		return "active"
	case "pending":
		if !owned {
			return "void"
		}
	}
	return r.Status
}

// Lists: permintaan pelaku (Mine) dan permintaan ke divisi yang ia putus (Incoming).
type Lists struct {
	Mine     []View `json:"mine"`
	Incoming []View `json:"incoming"`
}

func (s *Service) List(ctx context.Context, a Actor) (Lists, error) {
	out := Lists{Mine: []View{}, Incoming: []View{}}
	p := sqlc.ListAccessRequestsParams{RequesterID: opt(a.Sub.ID)}
	approver := !a.Sub.Service && (a.Sub.Role == access.RoleAdmin || a.Sub.Role == access.RoleManager)
	if approver && a.Sub.Role == access.RoleAdmin {
		p.AllIncoming = true
	} else if approver && a.Sub.Division != nil {
		p.DivisionID = opt(*a.Sub.Division)
	}
	rows, err := sqlc.New(s.pool).ListAccessRequests(ctx, p)
	if err != nil {
		return out, err
	}
	now := s.now()
	for _, r := range rows {
		v := View{ID: r.ID, Requester: idName{r.RequesterID, r.RequesterName}, RequesterRole: r.RequesterRole,
			FromDivision: idName{r.RequesterDivisionID, r.RequesterDivisionName}, Division: idName{r.DivisionID, r.DivisionName},
			Kind: r.Kind, Until: r.Until.Time, Note: textPtr(r.Note), State: stateOf(r, now),
			DecidedBy: textPtr(r.DecidedByName), DecidedAt: timePtr(r.DecidedAt), RejectNote: textPtr(r.RejectNote),
			EndedBy: textPtr(r.EndedByName), EndedAt: timePtr(r.EndedAt), CreatedAt: r.CreatedAt.Time}
		if r.RequesterID == a.Sub.ID {
			v.CanCancel = v.State == "pending"
			out.Mine = append(out.Mine, v)
			continue
		}
		if access.CanApproveAccess(a.Sub, r.DivisionID) {
			v.CanDecide = v.State == "pending"
			v.CanRevoke = v.State == "active"
			out.Incoming = append(out.Incoming, v)
		}
	}
	return out, nil
}

// Target: isi popup minta akses untuk satu divisi.
type Target struct {
	Division  idName         `json:"division"`
	Approvers []string       `json:"approvers"`
	Fallback  bool           `json:"fallback"`
	Requests  []TargetStatus `json:"requests"`
	MaxDays   int            `json:"max_days"`
	// Kinds (revisi 78): jenis yang boleh diminta pelaku ke divisi ini.
	Kinds []access.Kind `json:"kinds"`
}

type TargetStatus struct {
	ID         int64     `json:"id"`
	Kind       string    `json:"kind"`
	State      string    `json:"state"`
	Until      time.Time `json:"until"`
	RejectNote *string   `json:"reject_note"`
	CreatedAt  time.Time `json:"created_at"`
}

func (s *Service) Target(ctx context.Context, a Actor, division int64) (Target, error) {
	q := sqlc.New(s.pool)
	name, err := q.GetDivisionName(ctx, division)
	if errors.Is(err, pgx.ErrNoRows) {
		return Target{}, ErrNotFound
	}
	if err != nil {
		return Target{}, err
	}
	if direksi, err := q.DivisionIsDireksi(ctx, division); err != nil {
		return Target{}, err
	} else if direksi {
		return Target{}, errDireksiTarget
	}
	out := Target{Division: idName{division, name}, Approvers: []string{}, Requests: []TargetStatus{}, MaxDays: MaxDays,
		Kinds: access.Kinds}
	if access.IsDireksi(a.Sub) {
		out.Kinds = access.DireksiAskKinds
	}
	names, err := q.AccessApproverNames(ctx, division)
	if err != nil {
		return out, err
	}
	for _, n := range names {
		out.Approvers = append(out.Approvers, n.Name)
		out.Fallback = out.Fallback || n.Role == string(access.RoleAdmin)
	}
	rows, err := q.AccessRequestsForDivision(ctx, sqlc.AccessRequestsForDivisionParams{UserID: a.Sub.ID, DivisionID: division})
	if err != nil {
		return out, err
	}
	now := s.now()
	for _, r := range rows {
		st := r.Status
		if st == "approved" && !r.Until.Time.After(now) {
			st = "expired"
		} else if st == "approved" {
			st = "active"
		}
		out.Requests = append(out.Requests, TargetStatus{ID: r.ID, Kind: r.Kind, State: st, Until: r.Until.Time,
			RejectNote: textPtr(r.RejectNote), CreatedAt: r.CreatedAt.Time})
	}
	return out, nil
}

// Tick dipanggil job satu menit: pemilik izin yang habis sejak putaran sebelumnya (untuk access_changed), dan
// pengingat sekali sehari sebelum habis (lonceng saja, jawaban e9).
func (s *Service) Tick(ctx context.Context, since, until time.Time) ([]int64, error) {
	var changed []int64
	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		var err error
		changed, err = q.ExpiredAccessSince(ctx, sqlc.ExpiredAccessSinceParams{
			Since: pgtype.Timestamptz{Time: since, Valid: true}, Until: pgtype.Timestamptz{Time: until, Valid: true}})
		if err != nil {
			return err
		}
		soon, err := q.ClaimExpiringAccess(ctx)
		if err != nil {
			return err
		}
		for _, r := range soon {
			if err := q.InsertAccessNotifications(ctx, sqlc.InsertAccessNotificationsParams{Kind: NotifExpiring,
				AccessRequestID: r.ID, UserIds: []int64{r.RequesterID}}); err != nil {
				return err
			}
		}
		return nil
	})
	return changed, err
}
