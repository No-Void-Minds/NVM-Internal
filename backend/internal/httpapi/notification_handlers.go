package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"nvm-internal/internal/access"
	"nvm-internal/internal/akses"
	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/notify"
	"nvm-internal/internal/task"
	"nvm-internal/internal/whiteboard"
)

// Lonceng notifikasi (revisi 64, docs/notifikasi.md bagian 4). Semua rute memakai akun yang login, tidak pernah id
// akun dari URL.

const (
	notifPageSize = 20
	notifPageMax  = 50
)

type notificationItem struct {
	ID           int64     `json:"id"`
	Kind         string    `json:"kind"`
	TaskID       string    `json:"task_id"`
	TaskTitle    string    `json:"task_title"`
	TaskDeleted  bool      `json:"task_deleted"`
	SubtaskTitle *string   `json:"subtask_title"`
	ActorName    *string   `json:"actor_name"`
	CreatedAt    time.Time `json:"created_at"`
	Read         bool      `json:"read"`
	// Request: permintaan yang dirujuk notifikasi jenis request_* (revisi 64 N2), keadaannya saat ini.
	Request *notifRequest `json:"request"`
	// TaskHidden: task tidak lagi terlihat (izin habis, PIC dilepas); judulnya tidak dikirim (revisi 68).
	TaskHidden bool `json:"task_hidden"`
	// Access: permintaan izin lihat yang dirujuk notifikasi access_* (revisi 68), keadaannya saat ini.
	Access *notifAccess `json:"access"`
	// Borrow: PIC pinjaman yang dirujuk notifikasi borrow_* (revisi 68 P4), keadaannya saat ini.
	Borrow *notifBorrow `json:"borrow"`
	// CallMessage: pesan panggilan (revisi 69); null untuk jenis lain, "" bila dipanggil tanpa pesan.
	CallMessage *string `json:"call_message"`
	// Mention: komentar Whiteboard yang menyebut penerima (revisi 81).
	Mention *notifMention `json:"mention"`
}

// notifMention: Hidden berarti papan tidak lagi terlihat; judul dan potongan komentar tidak dikirim. Gone berarti
// komentar, kartu, atau papannya sudah dihapus.
type notifMention struct {
	BoardID    string `json:"board_id"`
	CardID     string `json:"card_id"`
	CommentID  string `json:"comment_id"`
	BoardTitle string `json:"board_title"`
	Excerpt    string `json:"excerpt"`
	Hidden     bool   `json:"hidden"`
	Gone       bool   `json:"gone"`
}

type notifBorrow struct {
	ID           int64   `json:"id"`
	Status       string  `json:"status"`
	User         string  `json:"user"`
	Division     idName  `json:"division"`
	TaskDivision string  `json:"task_division"`
	RejectNote   *string `json:"reject_note"`
	CanDecide    bool    `json:"can_decide"`
}

type notifAccess struct {
	ID         int64     `json:"id"`
	Kind       string    `json:"kind"`
	Division   idName    `json:"division"`
	Status     string    `json:"status"`
	Until      time.Time `json:"until"`
	RejectNote *string   `json:"reject_note"`
	CanDecide  bool      `json:"can_decide"`
}

type notifRequest struct {
	ID          int64   `json:"id"`
	Kind        string  `json:"kind"`
	Status      string  `json:"status"`
	Reason      string  `json:"reason"`
	ResolveNote *string `json:"resolve_note"`
	CanResolve  bool    `json:"can_resolve"`
}

func (s *Server) listNotifications(c *gin.Context) {
	ctx := c.Request.Context()
	userID := currentUser(c).ID
	limit := notifPageSize
	if v := c.Query("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > notifPageMax {
			writeError(c, http.StatusBadRequest, CodeBadRequest, "Jumlah notifikasi per halaman 1 sampai 50.")
			return
		}
		limit = n
	}
	var before pgtype.Int8
	if v := c.Query("before"); v != "" {
		n, err := strconv.ParseInt(v, 10, 64)
		if err != nil || n < 1 {
			writeError(c, http.StatusBadRequest, CodeBadRequest, "Penanda halaman notifikasi tidak dikenal.")
			return
		}
		before = pgtype.Int8{Int64: n, Valid: true}
	}
	q := sqlc.New(s.pool)
	v := s.taskViewer(c)
	// Satu baris lebih untuk tahu apakah masih ada halaman berikutnya.
	rows, err := q.ListNotifications(ctx, sqlc.ListNotificationsParams{UserID: userID, Before: before, Lim: int32(limit + 1),
		SeeAll: v.All, SeeDivisions: v.TaskDivisions, LeadDivision: int8Ptr64(v.LeadDivision)})
	if err != nil {
		s.internalError(c, err)
		return
	}
	unread, err := q.CountUnreadNotifications(ctx, userID)
	if err != nil {
		s.internalError(c, err)
		return
	}
	var next *int64
	if len(rows) > limit {
		rows = rows[:limit]
		next = &rows[limit-1].ID
	}
	actor := taskActor(c)
	sub := s.viewer(c)
	mentioned := []int64{}
	for _, r := range rows {
		mentioned = append(mentioned, whiteboard.MentionIDs(r.WbCommentBody.String)...)
	}
	names := map[int64]string{}
	if len(mentioned) > 0 {
		nr, err := q.ListUserNamesByIDs(ctx, mentioned)
		if err != nil {
			s.internalError(c, err)
			return
		}
		for _, n := range nr {
			names[n.ID] = n.Name
		}
	}
	items := make([]notificationItem, len(rows))
	for i, r := range rows {
		items[i] = notificationItem{
			ID: r.ID, Kind: r.Kind, TaskID: r.TaskID.String, TaskTitle: r.TaskTitle, TaskDeleted: r.TaskDeleted,
			SubtaskTitle: textPtr(r.SubtaskTitle), ActorName: textPtr(r.ActorName),
			CreatedAt: r.CreatedAt.Time, Read: r.ReadAt.Valid, TaskHidden: !r.TaskVisible,
			CallMessage: textPtr(r.CallMessage),
		}
		if !r.TaskVisible {
			items[i].TaskTitle, items[i].SubtaskTitle = "", nil
		}
		if r.AccessRequestID.Valid {
			items[i].Access = &notifAccess{
				ID: r.AccessRequestID.Int64, Kind: r.AccessKind.String, Status: r.AccessStatus.String,
				Division: idName{ID: r.AccessDivisionID.Int64, Name: r.AccessDivisionName.String},
				Until:    r.AccessUntil.Time, RejectNote: textPtr(r.AccessRejectNote),
				CanDecide: r.Kind == "access_request" && r.AccessStatus.String == "pending" &&
					access.CanApproveAccess(sub, r.AccessDivisionID.Int64),
			}
		}
		if r.WbCommentID.Valid && r.WbBoardID.Valid {
			m := &notifMention{BoardID: r.WbBoardID.String(), CardID: r.WbCardID.String(),
				CommentID: r.WbCommentID.String(), Gone: r.WbGone,
				Hidden: !(whiteboard.Actor{Sub: sub}).CanSeeBoard(int8Ptr(r.WbBoardDivisionID))}
			if !m.Hidden {
				m.BoardTitle = r.WbBoardTitle.String
				if !m.Gone {
					m.Excerpt = whiteboard.MentionExcerpt(r.WbCommentBody.String, names)
				}
			}
			items[i].Mention = m
		}
		if r.BorrowID.Valid {
			items[i].Borrow = &notifBorrow{
				ID: r.BorrowID.Int64, Status: r.BorrowStatus.String, User: r.BorrowUserName.String,
				Division:     idName{ID: r.BorrowDivisionID.Int64, Name: r.BorrowDivisionName.String},
				TaskDivision: r.TaskDivisionName.String, RejectNote: textPtr(r.BorrowRejectNote),
				// Penerima borrow_request adalah penyetuju saat diminta; server tetap memeriksa ulang saat memutus.
				CanDecide: r.Kind == task.NotifBorrowRequest && r.BorrowStatus.String == "pending" && !r.TaskDeleted,
			}
		}
		if r.RequestID.Valid && r.TaskVisible {
			open := r.RequestStatus.String == "open" && !r.TaskDeleted
			// Tombol Tolak hanya di notifikasi untuk penanggap, dihitung dengan aturan yang sama dengan service.
			asked := r.Kind == notify.RequestCheck || r.Kind == notify.RequestDelete
			items[i].Request = &notifRequest{
				ID: r.RequestID.Int64, Kind: r.RequestKind.String, Status: r.RequestStatus.String,
				Reason: r.RequestReason.String, ResolveNote: textPtr(r.RequestResolveNote),
				CanResolve: open && asked && task.CanResolve(actor.On(r.TaskDivisionID.Int64, false), r.TaskRequestedBy.Int64),
			}
		}
	}
	c.JSON(http.StatusOK, gin.H{"items": items, "unread": unread, "next_before": next})
}

func (s *Server) readNotification(c *gin.Context) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id < 1 {
		writeError(c, http.StatusNotFound, CodeNotFound, "Notifikasi tidak ditemukan.")
		return
	}
	userID := currentUser(c).ID
	_, err = sqlc.New(s.pool).MarkNotificationRead(c.Request.Context(), sqlc.MarkNotificationReadParams{ID: id, UserID: userID})
	if errors.Is(err, pgx.ErrNoRows) {
		writeError(c, http.StatusNotFound, CodeNotFound, "Notifikasi tidak ditemukan.")
		return
	}
	if err != nil {
		s.internalError(c, err)
		return
	}
	s.sendUnread(c.Request.Context(), userID)
	c.Status(http.StatusNoContent)
}

func (s *Server) readAllNotifications(c *gin.Context) {
	userID := currentUser(c).ID
	if err := sqlc.New(s.pool).MarkAllNotificationsRead(c.Request.Context(), userID); err != nil {
		s.internalError(c, err)
		return
	}
	s.sendUnread(c.Request.Context(), userID)
	c.Status(http.StatusNoContent)
}

// sendUnread mengirim jumlah belum dibaca ke semua tab penerima, termasuk tab lain milik orang yang sama yang baru
// saja menandai dibaca. Isi notifikasi tidak ikut; klien mengambilnya lewat REST.
func (s *Server) sendUnread(ctx context.Context, userID int64) {
	n, err := sqlc.New(s.pool).CountUnreadNotifications(ctx, userID)
	if err != nil {
		s.log.Warn("hitung notifikasi belum dibaca", "err", err)
		return
	}
	b, _ := json.Marshal(gin.H{"t": "notif", "unread": n})
	s.live.publishTo(userID, b)
}

// RunPush menjalankan worker pengirim Web Push. Tanpa VAPID tidak melakukan apa pun.
func (s *Server) RunPush(ctx context.Context) { s.push.Run(ctx, 4) }

// RunNotifyListener mendengarkan kanal pg_notify dari trigger notifications_announce dan meneruskan jumlah belum
// dibaca ke penerimanya. Koneksi yang putus disambung ulang; notifikasi yang terlewat selama putus tetap ada di
// database, dan klien mengambil ulang jumlahnya setiap kali WebSocket tersambung lagi.
func (s *Server) RunNotifyListener(ctx context.Context, log *slog.Logger) {
	for ctx.Err() == nil {
		if err := s.listenNotifications(ctx); err != nil && ctx.Err() == nil {
			log.Warn("pendengar notifikasi terputus, menyambung ulang", "err", err)
			select {
			case <-ctx.Done():
			case <-time.After(3 * time.Second):
			}
		}
	}
}

func (s *Server) listenNotifications(ctx context.Context) error {
	pc, err := s.pool.Acquire(ctx)
	if err != nil {
		return err
	}
	// Dilepas dari pool supaya koneksi yang sedang LISTEN tidak dipakai query lain.
	conn := pc.Hijack()
	defer conn.Close(context.Background())
	if _, err := conn.Exec(ctx, "LISTEN "+notify.Channel); err != nil {
		return err
	}
	for {
		n, err := conn.WaitForNotification(ctx)
		if err != nil {
			return err
		}
		uid, nid, _ := strings.Cut(n.Payload, " ")
		if id, err := strconv.ParseInt(uid, 10, 64); err == nil {
			s.sendUnread(ctx, id)
		}
		// pg_notify baru terkirim saat commit, jadi push juga selalu sesudah commit (bagian 5 "Mengirim").
		if id, err := strconv.ParseInt(nid, 10, 64); err == nil {
			s.push.Enqueue(id)
		}
	}
}

// Pengaturan notifikasi per orang (revisi 64 N4, docs/notifikasi.md bagian 6). Baris yang belum ada berarti semua
// aktif. push_muted_kinds hanya memengaruhi Web Push; lonceng tetap menerima semuanya kecuali pengingat yang
// dimatikan lewat reminder_enabled.
type notificationSettings struct {
	PushMutedKinds  []string `json:"push_muted_kinds"`
	ReminderEnabled *bool    `json:"reminder_enabled"`
}

var notificationKinds = []string{
	notify.PICTask, notify.PICSubtask, notify.TaskReady, notify.TaskRevision, notify.TaskCompleted,
	notify.RequestCheck, notify.RequestDelete, notify.RequestRejected, notify.RequestDone, notify.ReminderStale,
	// Revisi 68. access_expiring tidak ada di sini karena memang tidak pernah dikirim sebagai push.
	akses.NotifRequest, akses.NotifApproved, akses.NotifRejected, akses.NotifRevoked,
	task.NotifBorrowRequest, task.NotifBorrowApproved, task.NotifBorrowRejected,
	whiteboard.NotifMention,
}

func (s *Server) getNotificationSettings(c *gin.Context) {
	row, err := sqlc.New(s.pool).GetNotificationSettings(c.Request.Context(), currentUser(c).ID)
	if errors.Is(err, pgx.ErrNoRows) {
		on := true
		c.JSON(http.StatusOK, notificationSettings{PushMutedKinds: []string{}, ReminderEnabled: &on})
		return
	}
	if err != nil {
		s.internalError(c, err)
		return
	}
	c.JSON(http.StatusOK, notificationSettings{PushMutedKinds: row.PushMutedKinds, ReminderEnabled: &row.ReminderEnabled})
}

func (s *Server) saveNotificationSettings(c *gin.Context) {
	var req notificationSettings
	if err := c.ShouldBindJSON(&req); err != nil || req.PushMutedKinds == nil || req.ReminderEnabled == nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	// Disimpan berurutan tanpa duplikat, supaya isinya tidak bergantung urutan kotak centang di klien.
	muted := make([]string, 0, len(req.PushMutedKinds))
	for _, k := range notificationKinds {
		if slices.Contains(req.PushMutedKinds, k) {
			muted = append(muted, k)
		}
	}
	for _, k := range req.PushMutedKinds {
		if !slices.Contains(notificationKinds, k) {
			writeError(c, http.StatusBadRequest, CodeBadRequest, "Jenis notifikasi tidak dikenal.")
			return
		}
	}
	err := sqlc.New(s.pool).SaveNotificationSettings(c.Request.Context(), sqlc.SaveNotificationSettingsParams{
		UserID: currentUser(c).ID, PushMutedKinds: muted, ReminderEnabled: *req.ReminderEnabled,
	})
	if err != nil {
		s.internalError(c, err)
		return
	}
	c.JSON(http.StatusOK, notificationSettings{PushMutedKinds: muted, ReminderEnabled: req.ReminderEnabled})
}
