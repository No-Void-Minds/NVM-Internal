package httpapi

import (
	"context"
	"log/slog"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5/pgxpool"

	"nvm-internal/internal/access"
	"nvm-internal/internal/account"
	"nvm-internal/internal/activity"
	"nvm-internal/internal/akses"
	"nvm-internal/internal/auth"
	"nvm-internal/internal/config"
	"nvm-internal/internal/label"
	"nvm-internal/internal/panggil"
	"nvm-internal/internal/push"
	"nvm-internal/internal/storage"
	"nvm-internal/internal/task"
	"nvm-internal/internal/timeline"
	"nvm-internal/internal/todo"
	"nvm-internal/internal/whiteboard"
)

type Server struct {
	log          *slog.Logger
	pool         *pgxpool.Pool
	auth         *auth.Service
	tokens       auth.TokenIssuer
	cookieSecure bool
	cookieDomain string
	loginLimiter *ipLimiter
	accounts     *account.Service
	activities   *activity.Service
	labels       *label.Service
	todos        *todo.Service
	timeline     *timeline.Service
	akses        *akses.Service
	panggil      *panggil.Service
	whiteboard   *whiteboard.Service
	hub          *whiteboard.Hub
	// live menyiarkan perubahan task ke papan yang terbuka (revisi 47).
	live *taskLive
	// wsRecheck: jeda pemeriksaan ulang sesi koneksi WebSocket; dipendekkan di test.
	wsRecheck   time.Duration
	tasks       *task.Service
	files       *storage.Store
	avatars     *account.Avatars
	attachments *task.Attachments
	// now bisa diganti di test supaya waktu kuncian dan kedaluwarsa token bisa diuji.
	now func() time.Time
	// sockets: koneksi WebSocket (task dan Whiteboard) per pengguna, untuk ditutup seketika saat sesinya dicabut.
	sockets *userSockets
	// push mengirim Web Push (revisi 64); nil bila VAPID belum dipasang.
	push *push.Sender
}

// wsRecheckEvery: jeda pemeriksaan ulang sesi koneksi WebSocket Whiteboard. Variabel supaya test bisa
// memendekkannya.
var wsRecheckEvery = 60 * time.Second

func NewRouter(log *slog.Logger, pool *pgxpool.Pool, cfg config.Config) (*gin.Engine, error) {
	r, _, err := New(log, pool, cfg)
	return r, err
}

// New sama dengan NewRouter, ditambah Server supaya main bisa menjalankan ticker kemunculan yang menyiarkan task
// baru lewat hub papan yang sama (revisi 47).
func New(log *slog.Logger, pool *pgxpool.Pool, cfg config.Config) (*gin.Engine, *Server, error) {
	if cfg.AppEnv == "production" {
		gin.SetMode(gin.ReleaseMode)
	}

	tokens, err := auth.NewTokenIssuer(cfg.JWTSecret)
	if err != nil {
		return nil, nil, err
	}
	files, err := storage.Open(cfg.StorageDir)
	if err != nil {
		return nil, nil, err
	}
	log.Info("penyimpanan berkas siap", "dir", files.Root())

	s := &Server{
		log:          log,
		pool:         pool,
		auth:         auth.NewService(pool),
		tokens:       tokens,
		cookieSecure: cfg.CookieSecure,
		cookieDomain: cfg.CookieDomain,
		now:          time.Now,
		loginLimiter: newIPLimiter(30*time.Second, 10),
		accounts:     account.NewService(pool),
		activities:   activity.NewService(pool, files),
		labels:       label.NewService(pool),
		todos:        todo.NewService(pool),
		timeline:     timeline.NewService(pool),
		akses:        akses.NewService(pool),
		panggil:      panggil.NewService(pool),
		whiteboard:   whiteboard.NewService(pool),
		wsRecheck:    wsRecheckEvery,
		tasks:        task.NewService(pool),
		files:        files,
		attachments:  task.NewAttachments(pool, files),
		avatars:      account.NewAvatars(pool, files, log),
		live:         newTaskLive(),
		sockets:      newUserSockets(),
		push: push.NewSender(pool, log, push.Config{
			PublicKey: cfg.VAPIDPublicKey, PrivateKey: cfg.VAPIDPrivateKey.Reveal(), Subject: cfg.VAPIDSubject,
			TestHosts: cfg.PushTestHosts,
		}),
	}

	if s.push == nil {
		log.Info("Web Push mati: VAPID belum diisi, lonceng tetap jalan")
	} else {
		log.Info("Web Push aktif")
	}
	s.whiteboard.UseStorage(files)
	s.akses.UseClock(func() time.Time { return s.now() })
	s.hub = whiteboard.NewHub(s.whiteboard)
	// Hub hidup selama proses; Sweep melepas kunci kartu yang kehilangan detak.
	go s.hub.Run(context.Background())

	r := gin.New()
	// ClientIP dipakai limiter login dan kolom ip_address audit log. Header X-Forwarded-For dan X-Real-IP hanya
	// dipercaya dari TRUSTED_PROXIES (subnet jaringan Nginx di produksi, yang mengisinya dari CF-Connecting-IP).
	// Kosong di dev: tidak ada header yang dipercaya, jadi IP selalu alamat koneksi langsung.
	if err := r.SetTrustedProxies(cfg.TrustedProxies); err != nil {
		return nil, nil, err
	}
	r.Use(withRequestID(), s.accessLog(), s.recoverer())

	r.NoRoute(func(c *gin.Context) {
		writeError(c, 404, CodeNotFound, "Alamat tidak ditemukan.")
	})

	// no-store untuk semua jawaban API (S12-12): data pengelola dan sesi tidak boleh tertahan cache Cloudflare,
	// Nginx, atau browser. Foto profil menimpanya dengan cache sendiri karena URL-nya berversi (?v=).
	api := r.Group("/api", sameOrigin(), noStore())
	api.GET("/health", s.health)
	api.POST("/auth/login", s.limitLogin(), s.login)
	// Untuk forward_auth Caddy: dipanggil di setiap permintaan dashboard, jadi tidak memakai rate limit login.
	api.GET("/auth/verify", s.requireSession(), requirePasswordChanged(), s.verify)
	authed := api.Group("", s.requireSession())
	authed.GET("/auth/me", s.me)
	authed.POST("/auth/logout", s.logout)
	authed.POST("/auth/change-password", s.limitLogin(), s.changePassword)
	app := authed.Group("", requirePasswordChanged(), serviceReadOnly())
	// Rute /me selalu memakai akun yang login, tidak pernah id dari URL (S10-04).
	app.PUT("/me/profile", s.updateMyProfile)
	app.PUT("/me/avatar", s.uploadMyAvatar)
	app.DELETE("/me/avatar", s.deleteMyAvatar)
	app.GET("/me/task-counts", s.myTaskCounts)
	app.GET("/users/:id/avatar", s.userAvatar)
	// Revisi 63: Direksi ikut semua halaman pengelolaan; SPV tidak (tanpa Pengguna dan Audit log). Siapa boleh
	// mengelola akun siapa diperiksa di account lewat aturan level paket access.
	manage := app.Group("", requireRole(access.RoleDireksi, access.RoleSekretaris, access.RoleAdmin, access.RoleManager))
	// Hasil salinan Drive, isi halaman Status: hanya Admin manusia (revisi 73 keputusan 3 dan jawaban c6).
	app.GET("/drive-export/status", requireStatus(), s.driveExportStatus)
	manage.GET("/users", s.listUsers)
	manage.POST("/users", s.createUser)
	manage.PUT("/users/:id", s.updateUser)
	manage.POST("/users/:id/deactivate", s.setUserActive(false))
	manage.POST("/users/:id/activate", s.setUserActive(true))
	manage.POST("/users/:id/reset-password", s.resetUserPassword)
	manage.POST("/users/:id/unlock", s.unlockUser)
	// Revisi 60: cabut semua sesi (Admin dan Manajer) dan penanda akun layanan (Admin manusia, dicek di handler).
	manage.POST("/users/:id/revoke-sessions", s.revokeSessions)
	manage.POST("/users/:id/service", s.setUserService)
	// Revisi 66: hapus data nonaktif dengan konfirmasi ketik ulang; tanpa pulihkan.
	manage.POST("/users/:id/delete", s.deleteUser)
	app.GET("/divisions", s.listDivisions)
	app.GET("/divisions/:id/dashboard", s.divisionDashboard)
	app.PUT("/divisions/:id/dashboard", s.setDivisionDashboard)
	app.GET("/direksi-divisions", s.listDireksiDivisions)
	app.POST("/direksi-divisions", s.createDireksiDivision)
	app.PUT("/direksi-divisions/:id/views", s.setDireksiViews)
	manage.POST("/divisions", s.createDivision)
	manage.PUT("/divisions/:id", s.renameDivision)
	manage.POST("/divisions/:id/deactivate", s.setDivisionActive(false))
	manage.POST("/divisions/:id/activate", s.setDivisionActive(true))
	manage.POST("/divisions/:id/delete", s.deleteDivision)
	manage.GET("/audit-logs", s.listAuditLogs)
	app.GET("/labels", s.listLabels)
	manage.POST("/labels", s.createLabel)
	manage.PUT("/labels/:id", s.updateLabel)
	manage.POST("/labels/:id/deactivate", s.setLabelActive(false))
	manage.POST("/labels/:id/activate", s.setLabelActive(true))
	manage.POST("/labels/:id/delete", s.deleteLabel)
	app.GET("/tasks", s.listTasks)
	// Revisi 64: lonceng notifikasi. Jumlah belum dibaca dikirim lewat /tasks/ws hanya ke penerimanya.
	// Izin lihat divisi lain (revisi 68).
	// Revisi 69: Panggil tim.
	app.GET("/panggil/targets", s.panggilTargets)
	app.POST("/panggil", s.sendPanggil)
	app.GET("/akses", s.listAkses)
	app.GET("/akses/divisions/:id", s.aksesTarget)
	app.POST("/akses/requests", s.createAksesRequest)
	app.POST("/akses/requests/:id/cancel", s.cancelAksesRequest)
	app.POST("/akses/requests/:id/approve", s.decideAkses("approve"))
	app.POST("/akses/requests/:id/reject", s.decideAkses("reject"))
	app.POST("/akses/requests/:id/revoke", s.decideAkses("revoke"))
	app.POST("/akses/borrows/:borrowId/approve", s.taskEvent(aksiUbah), s.decideBorrow(true))
	app.POST("/akses/borrows/:borrowId/reject", s.taskEvent(aksiUbah), s.decideBorrow(false))
	app.GET("/notifications", s.listNotifications)
	app.POST("/notifications/read-all", s.readAllNotifications)
	app.POST("/notifications/:id/read", s.readNotification)
	app.GET("/notifications/settings", s.getNotificationSettings)
	app.PUT("/notifications/settings", s.saveNotificationSettings)
	// Web Push per perangkat (revisi 64 N3).
	app.GET("/push/key", s.pushKey)
	app.GET("/push/subscriptions", s.listPushSubscriptions)
	app.PUT("/push/subscriptions", s.savePushSubscription)
	app.DELETE("/push/subscriptions/:id", s.deletePushSubscription)
	// Revisi 47: koneksi realtime papan task. Event disiarkan middleware taskEvent di rute yang mengubah task.
	app.GET("/tasks/ws", s.taskSocket)
	app.GET("/board", s.board)
	app.GET("/archive", s.archive)
	app.GET("/people", s.listPeople)
	app.GET("/people/:id", s.getPerson)
	// Revisi 68: semua rute satu task lewat pemeriksaan lihat dulu; task yang tidak terlihat dijawab 404.
	tk := app.Group("/tasks/:id", s.requireTaskVisible())
	tk.GET("", s.getTask)
	// Tanpa middleware peran: Staf dan Manajer boleh membuat task (revisi 27), dan pembuat task boleh
	// mengubah serta menghapus task buatannya selama belum Completed (revisi 58). Keduanya dicek di service, yang
	// memegang status dan pembuat task.
	ubah, pindah := s.taskEvent(aksiUbah), s.taskEvent(aksiPindah)
	app.POST("/tasks", s.taskEvent(aksiBaru), s.createTask)
	tk.PUT("", ubah, s.updateTask)
	tk.DELETE("", s.taskEvent(aksiHapus), s.deleteTask)
	// Stop seri: Manajer divisi task dan pembuat (revisi 58, 63 O2); haknya dicek di service.
	tk.POST("/stop-series", ubah, s.stopSeries)
	tk.PUT("/labels", ubah, s.setTaskLabels)
	tk.POST("/deliverable-links", ubah, s.addDeliverableLink)
	tk.DELETE("/deliverable-links/:linkId", ubah, s.removeDeliverableLink)
	tk.POST("/move", pindah, s.moveTask)
	// Revisi 64: permintaan dari PIC ke pembuat task. Siaran ubah membuat detail yang terbuka memuat ulang.
	tk.POST("/requests", ubah, s.createTaskRequest)
	tk.POST("/requests/:requestId/reject", ubah, s.rejectTaskRequest)
	tk.POST("/attachments", ubah, s.uploadAttachment)
	tk.GET("/attachments/:attachmentId", s.downloadAttachment)
	tk.DELETE("/attachments/:attachmentId", ubah, s.deleteAttachment)
	tk.PUT("/subtasks/:subtaskId/done", s.taskEvent(aksiCentang), s.setSubtaskDone)
	// Tanpa middleware peran: PIC task menyusun sub task dan membaginya ke PIC lain (revisi 7). Haknya dicek di service.
	tk.POST("/subtasks", ubah, s.addSubtask)
	tk.PUT("/subtasks/:subtaskId", ubah, s.updateSubtask)
	tk.DELETE("/subtasks/:subtaskId", ubah, s.deleteSubtask)
	// Revisi 76: tautan hasil sub task, hak sama dengan mengisi hasil sub task (dicek di service).
	tk.POST("/subtasks/:subtaskId/result-links", ubah, s.addSubtaskResultLink)
	tk.DELETE("/subtasks/:subtaskId/result-links/:linkId", ubah, s.removeSubtaskResultLink)
	tk.POST("/subtasks/:subtaskId/attachments", ubah, s.uploadSubtaskAttachment)
	// Aktivitas Harian (revisi 21). Hak lihat dan ubah dicek di service; Direksi ditolak di depan untuk semua rute
	// Aktivitas, termasuk ekspor dan lampiran (revisi 73 keputusan 7).
	act := app.Group("/activities", noDireksiAktivitas())
	act.GET("", s.listActivities)
	act.GET("/me", s.myActivities)
	act.PUT("", s.saveActivity)
	act.PUT("/link", s.linkActivity)
	// Hak ekspor per divisi dicek di handler (revisi 63 O2).
	act.GET("/export", s.exportActivities)
	// To Do pribadi (revisi 28). Semua rute memakai akun yang login; tidak ada rute untuk To Do orang lain,
	// dan id milik orang lain dijawab 404 supaya keberadaannya tidak bocor.
	app.GET("/todos", s.listTodos)
	app.POST("/todos", s.addTodo)
	app.PUT("/todos/order", s.reorderTodos)
	app.POST("/todos/clear-done", s.clearDoneTodos)
	app.PUT("/todos/:todoId", s.renameTodo)
	app.PUT("/todos/:todoId/done", s.setTodoDone)
	app.DELETE("/todos/:todoId", s.deleteTodo)
	// Timeline (revisi 30). Semua yang login membaca; hak tulis per divisi diperiksa di timeline.Service (revisi 63 O3).
	app.GET("/timeline/events", s.listTimelineEvents)
	app.POST("/timeline/events", s.createTimelineEvent)
	app.PUT("/timeline/events/:id", s.updateTimelineEvent)
	app.DELETE("/timeline/events/:id", s.deleteTimelineEvent)
	app.GET("/timeline/notes", s.listTimelineNotes)
	app.POST("/timeline/notes", s.createTimelineNote)
	app.PUT("/timeline/notes/order", s.reorderTimelineNotes)
	app.PUT("/timeline/notes/:id", s.updateTimelineNote)
	app.DELETE("/timeline/notes/:id", s.deleteTimelineNote)
	// Lampiran per jam (revisi 24). Haknya sama dengan isian aktivitas dan dicek di service.
	act.POST("/files", s.uploadActivityFile)
	act.GET("/files/:fileId", s.downloadActivityFile)
	act.DELETE("/files/:fileId", s.deleteActivityFile)

	// Whiteboard (docs/whiteboard.md): baca untuk semua, tulis hanya Staf dan Manajer.
	wb := app.Group("/whiteboard")
	wbWrite := wb.Group("", wbWriter())
	// :id boleh "root" untuk papan akar.
	wb.GET("/search", s.wbSearch)
	wb.GET("/boards/:id", s.wbBoard)
	wbWrite.PUT("/boards/:id", s.wbRenameBoard)
	wb.GET("/boards/:id/activity", s.wbActivity)
	wb.GET("/ws", s.wbSocket)
	wbWrite.POST("/boards/:id/cards", s.wbCreateCard)
	wbWrite.POST("/boards/:id/cards/patch", s.wbPatchCards)
	wbWrite.POST("/boards/:id/cards/delete", s.wbDeleteCards)
	wbWrite.POST("/boards/:id/cards/:cardId/checklist", s.wbChecklist)
	wb.GET("/trash", s.wbTrash)
	wbWrite.POST("/trash/:batch/restore", s.wbRestore)
	wb.GET("/boards", s.wbBoards)
	wb.GET("/homes", s.wbHomes)
	wb.GET("/people", s.wbPeople)
	wb.GET("/files/:fileId", s.wbFile)
	wbWrite.POST("/boards/:id/files", s.wbUpload)
	wbWrite.POST("/boards/:id/cards/:cardId/file", s.wbReplaceFile)
	wbWrite.POST("/preview", s.wbPreview)
	wbWrite.POST("/boards/:id/cards/:cardId/table", s.wbTable)
	wbWrite.POST("/boards/:id/drawings", s.wbCreateDrawing)
	wbWrite.POST("/boards/:id/cards/:cardId/drawing", s.wbDrawing)
	wbWrite.POST("/boards/:id/move", s.wbMove)
	wbWrite.POST("/boards/:id/connectors", s.wbCreateConnector)
	wbWrite.PUT("/boards/:id/connectors/:connectorId", s.wbUpdateConnector)
	wbWrite.DELETE("/boards/:id/connectors/:connectorId", s.wbDeleteConnector)
	wb.GET("/boards/:id/cards/:cardId/comments", s.wbComments)
	wb.GET("/boards/:id/mention-candidates", s.wbMentionCandidates)
	wbWrite.POST("/boards/:id/cards/:cardId/comments", s.wbAddComment)
	wbWrite.PUT("/comments/:commentId", s.wbEditComment)
	wbWrite.DELETE("/comments/:commentId", s.wbDeleteComment)
	wb.GET("/templates", s.wbTemplates)
	wbWrite.PUT("/boards/:id/template", s.wbSetTemplate)
	wbWrite.POST("/boards/:id/from-template", s.wbFromTemplate)

	return r, s, nil
}
