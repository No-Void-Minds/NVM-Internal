package task

import (
	"context"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"

	"nvm-internal/internal/apperr"
	"nvm-internal/internal/audit"
	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/notify"
)

// Permintaan "Minta dicek" dan "Minta dihapus" dari PIC ke pembuat task (revisi 64 N2, docs/notifikasi.md bagian 3).

const (
	RequestCheck  = "check"
	RequestDelete = "delete"
	// maxRequestText sama dengan batas catatan revisi.
	maxRequestText = 500
)

var (
	ErrRequestNotFound = errors.New("permintaan tidak ditemukan")
	// ErrRequestOpen: permintaan jenis yang sama dari peminta yang sama di task ini masih terbuka (409).
	ErrRequestOpen = errors.New("permintaan masih terbuka")
	// ErrRequestResolved: permintaan sudah ditolak atau ditutup orang lain lebih dulu (409).
	ErrRequestResolved = errors.New("permintaan sudah ditindaklanjuti")
	// ErrRequestTaskClosed: task Completed tidak menerima permintaan (409).
	ErrRequestTaskClosed = errors.New("task sudah selesai")

	errRequestForbidden = forbidden("Hanya PIC task atau PIC sub task yang bisa mengirim permintaan ke pembuat task.")
	errRequestOwnTask   = forbidden("Kamu pembuat task ini. Tindak lanjuti langsung dari detail task.")
	errResolveForbidden = forbidden("Permintaan ini hanya bisa ditindaklanjuti pembuat task atau pemimpin divisinya.")
)

var requestNotifKind = map[string]string{RequestCheck: notify.RequestCheck, RequestDelete: notify.RequestDelete}

// CanRequest: PIC task atau PIC sub task (juga dari divisi lain), bukan pembuatnya sendiri, selama task belum
// Completed. Admin tidak pernah menjadi PIC.
func CanRequest(isPIC, isSubtaskPIC, isCreator bool, status Status) bool {
	return (isPIC || isSubtaskPIC) && !isCreator && status != Completed
}

// CanResolve: pembuat yang hak pembuatnya masih berlaku, atau pemimpin divisi task (Manajer dan SPV divisinya,
// Direksi, AI). Hanya sah sesudah On.
func CanResolve(a Actor, requestedBy int64) bool {
	return (a.Role == RoleManager && a.member) || a.Creator(requestedBy)
}

func cleanRequestText(s, empty string) (string, error) {
	s = strings.TrimSpace(s)
	switch {
	case s == "":
		return "", apperr.Invalid(empty)
	case utf8.RuneCountInString(s) > maxRequestText:
		return "", apperr.Invalid("Alasan maksimal 500 karakter.")
	}
	return s, nil
}

// CreateRequest mengirim permintaan ke penanggapnya. Task tidak berubah, jadi versinya tidak naik.
func (s *Service) CreateRequest(ctx context.Context, actor Actor, taskID, kind, reason string) (int64, error) {
	if kind != RequestCheck && kind != RequestDelete {
		return 0, apperr.Invalid("Jenis permintaan tidak dikenal.")
	}
	reason, err := cleanRequestText(reason, "Tulis alasan permintaanmu.")
	if err != nil {
		return 0, err
	}
	var id int64
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		// Dikunci supaya permintaan tidak bisa masuk di antara hapus atau Completed dan commit-nya.
		cur, err := q.GetTaskForUpdate(ctx, taskID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		isPIC, err := q.IsTaskAssignee(ctx, sqlc.IsTaskAssigneeParams{TaskID: taskID, UserID: actor.ID})
		if err != nil {
			return err
		}
		mine, err := q.ListMySubtasks(ctx, sqlc.ListMySubtasksParams{TaskIds: []string{taskID}, UserID: actor.ID})
		if err != nil {
			return err
		}
		switch {
		case actor.Role == RoleAdmin || (!isPIC && len(mine) == 0):
			return errRequestForbidden
		case actor.ID == cur.RequestedBy:
			return errRequestOwnTask
		case Status(cur.Status) == Completed:
			return ErrRequestTaskClosed
		}
		id, err = q.InsertTaskRequest(ctx, sqlc.InsertTaskRequestParams{
			TaskID: taskID, Kind: kind, RequestedBy: actor.ID, Reason: reason,
		})
		var pgErr *pgconn.PgError
		if errors.As(err, &pgErr) && pgErr.Code == "23505" {
			return ErrRequestOpen
		}
		if err != nil {
			return err
		}
		to, err := q.RequestResponders(ctx, taskID)
		if err != nil {
			return err
		}
		if err := notify.Send(ctx, q, notify.Event{
			Kind: requestNotifKind[kind], TaskID: taskID, RequestID: id, ActorID: actor.ID, To: to,
		}); err != nil {
			return err
		}
		return audit.Change(ctx, q, actor.auditActor(), "task_request_created", "task", taskID, nil,
			map[string]any{"request_id": id, "kind": kind, "reason": reason})
	})
	return id, err
}

// RejectRequest menolak satu permintaan terbuka dengan alasan, lalu mengabari pemintanya.
func (s *Service) RejectRequest(ctx context.Context, actor Actor, taskID string, requestID int64, note string) error {
	note, err := cleanRequestText(note, "Tulis alasan penolakan.")
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		cur, err := q.GetTaskForUpdate(ctx, taskID)
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrNotFound
		}
		if err != nil {
			return err
		}
		req, err := q.GetTaskRequestForUpdate(ctx, sqlc.GetTaskRequestForUpdateParams{ID: requestID, TaskID: taskID})
		if errors.Is(err, pgx.ErrNoRows) {
			return ErrRequestNotFound
		}
		if err != nil {
			return err
		}
		if !CanResolve(actor.On(cur.DivisionID, false), cur.RequestedBy) {
			return errResolveForbidden
		}
		if req.Status != "open" {
			return ErrRequestResolved
		}
		if err := q.RejectTaskRequest(ctx, sqlc.RejectTaskRequestParams{
			ID: requestID, ResolvedBy: pgtype.Int8{Int64: actor.ID, Valid: true}, Note: pgtype.Text{String: note, Valid: true},
		}); err != nil {
			return err
		}
		if err := notify.Send(ctx, q, notify.Event{
			Kind: notify.RequestRejected, TaskID: taskID, RequestID: requestID, ActorID: actor.ID, To: []int64{req.RequestedBy},
		}); err != nil {
			return err
		}
		return audit.Change(ctx, q, actor.auditActor(), "task_request_rejected", "task", taskID, nil,
			map[string]any{"request_id": requestID, "kind": req.Kind, "requested_by": req.RequestedBy, "reason": note})
	})
}

// closeRequests menutup permintaan terbuka jenis kinds di task ini dengan status done atau closed, mengabari
// pemintanya, dan mencatatnya di riwayat task. Dipanggil di transaksi hapus dan pindah status.
func closeRequests(ctx context.Context, q *sqlc.Queries, actor Actor, taskID, status string, kinds ...string) error {
	rows, err := q.CloseTaskRequests(ctx, sqlc.CloseTaskRequestsParams{
		Status: status, ResolvedBy: pgtype.Int8{Int64: actor.ID, Valid: true}, TaskID: taskID, Kinds: kinds,
	})
	if err != nil {
		return err
	}
	for _, r := range rows {
		if err := notify.Send(ctx, q, notify.Event{
			Kind: notify.RequestDone, TaskID: taskID, RequestID: r.ID, ActorID: actor.ID, To: []int64{r.RequestedBy},
		}); err != nil {
			return err
		}
		if err := audit.Change(ctx, q, actor.auditActor(), "task_request_"+status, "task", taskID, nil,
			map[string]any{"request_id": r.ID, "kind": r.Kind, "requested_by": r.RequestedBy}); err != nil {
			return err
		}
	}
	return nil
}

// ListRequests: semua permintaan task ini, terbaru dulu.
func (s *Service) ListRequests(ctx context.Context, taskID string) ([]sqlc.ListTaskRequestsRow, error) {
	return sqlc.New(s.pool).ListTaskRequests(ctx, taskID)
}
