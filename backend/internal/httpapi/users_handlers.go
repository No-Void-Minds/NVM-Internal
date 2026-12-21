package httpapi

import (
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"nvm-internal/internal/access"
	"nvm-internal/internal/account"
)

type userItem struct {
	ID       int64  `json:"id"`
	Name     string `json:"name"`
	Username string `json:"username"`
	Role     string `json:"role"`
	// Null untuk Direksi, Admin, dan akun layanan (revisi 63).
	DivisionID   *int64     `json:"division_id"`
	DivisionName string     `json:"division_name"`
	Status       string     `json:"status"`
	LockedUntil  *time.Time `json:"locked_until"`
	LastLoginAt  *time.Time `json:"last_login_at"`
	JobTitle     *string    `json:"job_title"`
	AvatarID     *string    `json:"avatar_id"`
	// Akses tambahan yang tersimpan (revisi 38). Manajer selalu false di sini karena aksesnya melekat pada
	// perannya; frontend menampilkannya tercentang dan nonaktif.
	account.Access
	// Akun layanan (revisi 60).
	IsService bool `json:"is_service"`
	// CanManage dan CanSetService dihitung paket access dari level pelaku (revisi 63), supaya menu di halaman
	// Pengguna tidak memakai aturan yang ditulis ulang di frontend. Servis tetap memeriksa ulang.
	CanManage     bool `json:"can_manage"`
	CanSetService bool `json:"can_set_service"`
	CanDelete     bool `json:"can_delete"`
}

// listUsers mengembalikan semua akun sekaligus. Dengan sekitar 50 pengguna (revisi 63), filter peran, divisi,
// dan status cukup dilakukan di frontend tanpa pagination.
func (s *Server) listUsers(c *gin.Context) {
	me := s.actor(c)
	rows, err := s.accounts.List(c.Request.Context())
	if err != nil {
		s.internalError(c, err)
		return
	}
	now := s.now()
	items := make([]userItem, 0, len(rows))
	for _, r := range rows {
		item := userItem{
			ID:           r.ID,
			Name:         r.Name,
			Username:     r.Username,
			Role:         string(r.Role),
			DivisionID:   int8Ptr(r.DivisionID),
			DivisionName: r.DivisionName,
			Status:       "aktif",
			JobTitle:     textPtr(r.JobTitle),
			AvatarID:     avatarID(r.AvatarID),
			Access: account.Access{
				ManageTimeline: r.CanManageTimeline, ManageNotes: r.CanManageNotes,
			},
			IsService:     r.IsService,
			CanManage:     account.CanManage(me, r.ID, r.Role, r.IsService),
			CanSetService: account.CanSetService(me, r.ID, r.Role, r.IsService),
			CanDelete:     account.CanDelete(me, r.ID, r.Role, r.IsService, r.IsActive),
		}
		if r.LockedUntil.Valid && r.LockedUntil.Time.After(now) {
			item.Status = "terkunci"
			item.LockedUntil = &r.LockedUntil.Time
		}
		if !r.IsActive {
			item.Status = "nonaktif"
		}
		if r.LastLoginAt.Valid {
			item.LastLoginAt = &r.LastLoginAt.Time
		}
		items = append(items, item)
	}
	c.JSON(http.StatusOK, gin.H{"users": items})
}

type createUserRequest struct {
	Name       string `json:"name"`
	Username   string `json:"username"`
	Role       string `json:"role"`
	DivisionID *int64 `json:"division_id"`
	Password   string `json:"password"`
	account.Access
}

func (s *Server) createUser(c *gin.Context) {
	var req createUserRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	id, err := s.accounts.Create(c.Request.Context(), s.actor(c), account.CreateInput{
		Name:     req.Name,
		Username: req.Username,
		Role:     access.Role(req.Role),
		Division: req.DivisionID,
		Password: req.Password,
		Access:   req.Access,
	})
	if err != nil {
		s.writeAccountError(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

type updateUserRequest struct {
	Name       string `json:"name"`
	Role       string `json:"role"`
	DivisionID *int64 `json:"division_id"`
	// Pointer: akses yang tidak dikirim tidak diubah, supaya klien lama yang belum mengenal akses tambahan
	// (revisi 38) tidak mencabutnya diam-diam saat mengubah nama atau divisi.
	ManageTimeline *bool `json:"can_manage_timeline"`
	ManageNotes    *bool `json:"can_manage_notes"`
}

func (s *Server) updateUser(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req updateUserRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	scope, err := s.accounts.Update(c.Request.Context(), s.actor(c), id, account.UpdateInput{
		Name:     req.Name,
		Role:     access.Role(req.Role),
		Division: req.DivisionID,
		Access: account.AccessPatch{
			ManageTimeline: req.ManageTimeline, ManageNotes: req.ManageNotes,
		},
	})
	if err != nil {
		s.writeAccountError(c, err)
		return
	}
	if scope {
		s.sockets.close(id)
	}
	s.wbPersonChanged(c.Request.Context(), id)
	c.Status(http.StatusNoContent)
}

func (s *Server) setUserActive(active bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := pathID(c)
		if !ok {
			return
		}
		if err := s.accounts.SetActive(c.Request.Context(), s.actor(c), id, active); err != nil {
			s.writeAccountError(c, err)
			return
		}
		if !active {
			s.sockets.close(id)
		}
		s.wbPersonChanged(c.Request.Context(), id)
		c.Status(http.StatusNoContent)
	}
}

// deleteRequest: hapus data nonaktif (revisi 66) wajib menyertakan username atau nama yang diketik ulang.
type deleteRequest struct {
	Confirm string `json:"confirm"`
}

func bindDelete(c *gin.Context) (string, bool) {
	var req deleteRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return "", false
	}
	return req.Confirm, true
}

func (s *Server) deleteUser(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	confirm, ok := bindDelete(c)
	if !ok {
		return
	}
	if err := s.accounts.Delete(c.Request.Context(), s.actor(c), id, confirm); err != nil {
		s.writeAccountError(c, err)
		return
	}
	s.wbPersonChanged(c.Request.Context(), id)
	c.Status(http.StatusNoContent)
}

type resetPasswordRequest struct {
	Password string `json:"password"`
}

func (s *Server) resetUserPassword(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req resetPasswordRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	if err := s.accounts.ResetPassword(c.Request.Context(), s.actor(c), id, req.Password); err != nil {
		s.writeAccountError(c, err)
		return
	}
	s.sockets.close(id)
	c.Status(http.StatusNoContent)
}

// revokeSessions: "Cabut semua sesi" (revisi 60). REST langsung ditolak karena token_version naik; WebSocket task
// dan Whiteboard akun itu ditutup seketika, tidak menunggu pemeriksaan ulang 60 detik.
func (s *Server) revokeSessions(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if err := s.accounts.RevokeSessions(c.Request.Context(), s.actor(c), id); err != nil {
		s.writeAccountError(c, err)
		return
	}
	s.sockets.close(id)
	c.Status(http.StatusNoContent)
}

type serviceRequest struct {
	On *bool `json:"on"`
	// Role dan DivisionID wajib saat mematikan penanda (revisi 63): akun layanan berperan Manajer tanpa divisi.
	Role       string `json:"role"`
	DivisionID *int64 `json:"division_id"`
}

// setUserService menyalakan atau mematikan penanda akun layanan (revisi 60, 61, 63). Siapa boleh terhadap siapa
// diperiksa di account.SetService lewat aturan level paket access.
func (s *Server) setUserService(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req serviceRequest
	if err := c.ShouldBindJSON(&req); err != nil || req.On == nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	off := account.ServiceOff{Role: access.Role(req.Role), Division: req.DivisionID}
	if err := s.accounts.SetService(c.Request.Context(), s.actor(c), id, *req.On, off); err != nil {
		s.writeAccountError(c, err)
		return
	}
	s.wbPersonChanged(c.Request.Context(), id)
	c.Status(http.StatusNoContent)
}

func (s *Server) unlockUser(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if err := s.accounts.Unlock(c.Request.Context(), s.actor(c), id); err != nil {
		s.writeAccountError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// pathID membaca :id dari URL. ID yang bukan angka diperlakukan sama dengan ID yang tidak ada.
func pathID(c *gin.Context) (int64, bool) {
	id, err := strconv.ParseInt(c.Param("id"), 10, 64)
	if err != nil || id <= 0 {
		writeError(c, http.StatusNotFound, CodeNotFound, "Data tidak ditemukan.")
		return 0, false
	}
	return id, true
}

func (s *Server) writeAccountError(c *gin.Context, err error) {
	var ve *account.ValidationError
	switch {
	case errors.As(err, &ve):
		writeFieldError(c, http.StatusBadRequest, CodeBadRequest, ve.Message, ve.Field)
	case errors.Is(err, account.ErrNotFound):
		writeError(c, http.StatusNotFound, CodeNotFound, "Akun tidak ditemukan.")
	case errors.Is(err, account.ErrUsernameTaken):
		writeError(c, http.StatusConflict, CodeConflict, "Username sudah dipakai akun lain.")
	case errors.Is(err, account.ErrSelf):
		writeError(c, http.StatusForbidden, CodeForbidden, "Akunmu sendiri tidak bisa diubah dari halaman Pengguna. Nama dan foto lewat halaman Profil, password lewat Ganti password.")
	case errors.Is(err, account.ErrNotManageable):
		writeError(c, http.StatusForbidden, CodeForbidden, "Kamu hanya bisa mengelola akun yang levelnya di bawah peranmu.")
	case errors.Is(err, account.ErrRoleNotAllowed):
		writeError(c, http.StatusForbidden, CodeForbidden, "Kamu tidak bisa memberi peran yang setara atau di atas peranmu.")
	case errors.Is(err, account.ErrServiceNoSet):
		writeError(c, http.StatusForbidden, CodeForbidden, "Akun layanan tidak bisa mengubah penanda akun layanan, termasuk penandanya sendiri.")
	case errors.Is(err, account.ErrLastKeeper):
		writeError(c, http.StatusConflict, CodeConflict, "Harus ada minimal satu Admin manusia yang aktif. Aktifkan atau jadikan Admin akun lain dulu.")
	case errors.Is(err, account.ErrDivisionNotFound):
		writeError(c, http.StatusNotFound, CodeNotFound, "Divisi tidak ditemukan.")
	case errors.Is(err, account.ErrServiceNoDelete):
		writeError(c, http.StatusForbidden, CodeForbidden, "Akun layanan tidak bisa menghapus data. Hapus hanya oleh Direksi, Admin, atau Manajer.")
	case errors.Is(err, account.ErrDashboardForbidden):
		writeError(c, http.StatusForbidden, CodeForbidden, "Tautan Dashboard divisi ini hanya bisa diubah Manajer divisinya, Direksi atau Sekretaris divisi direksinya, atau Admin.")
	case errors.Is(err, account.ErrDireksiForbidden):
		writeError(c, http.StatusForbidden, CodeForbidden, "Divisi direksi dan daftar divisi yang boleh dilihatnya hanya diatur Admin dan Direksi divisi itu.")
	case errors.Is(err, account.ErrDivisionNameTaken):
		writeError(c, http.StatusConflict, CodeConflict, "Nama divisi sudah dipakai.")
	default:
		s.internalError(c, err)
	}
}
