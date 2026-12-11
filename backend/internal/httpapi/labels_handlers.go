package httpapi

import (
	"errors"
	"net/http"

	"github.com/gin-gonic/gin"

	"nvm-internal/internal/access"
	"nvm-internal/internal/apperr"
	"nvm-internal/internal/label"
)

type labelItem struct {
	ID           int64  `json:"id"`
	Name         string `json:"name"`
	Color        string `json:"color"`
	DivisionID   *int64 `json:"division_id"`
	DivisionName string `json:"division_name,omitempty"`
	IsActive     bool   `json:"is_active"`
	TaskCount    int32  `json:"task_count"`
	// CanManage: pelaku boleh mengubah dan menonaktifkan label ini (revisi 63 O2, access.CanManageLabel).
	CanManage bool `json:"can_manage"`
	// CanDelete (revisi 66): label nonaktif yang boleh dikelola, oleh manusia.
	CanDelete bool `json:"can_delete"`
}

// listLabels terbuka untuk semua akun yang sudah masuk: Staf butuh daftar ini untuk memasang label
// dan untuk filter papan. Isinya label semua divisi dan label divisi yang terlihat (revisi 68). Penyaringan label yang boleh dipasang Staf tetap dicek ulang saat memasang.
func (s *Server) listLabels(c *gin.Context) {
	rows, err := s.labels.List(c.Request.Context())
	if err != nil {
		s.internalError(c, err)
		return
	}
	subj := s.viewer(c)
	now := s.now()
	items := make([]labelItem, 0, len(rows))
	for _, r := range rows {
		// Revisi 68 (jawaban e6): label divisi lain hanya terlihat dengan izin Task divisi itu.
		if r.DivisionID.Valid && !access.CanSee(subj, access.KindTask, r.DivisionID.Int64, now) {
			continue
		}
		item := labelItem{ID: r.ID, Name: r.Name, Color: r.Color, IsActive: r.IsActive, TaskCount: r.TaskCount}
		if r.DivisionID.Valid {
			id := r.DivisionID.Int64
			item.DivisionID = &id
			item.DivisionName = r.DivisionName.String
		}
		item.CanManage = access.CanManageLabel(subj, item.DivisionID)
		item.CanDelete = item.CanManage && !r.IsActive && !subj.Service
		items = append(items, item)
	}
	// can_manage_shared: boleh membuat label untuk semua divisi; Manajer hanya label divisinya.
	c.JSON(http.StatusOK, gin.H{"labels": items, "palette": label.Palette,
		"can_manage_shared": access.CanManageLabel(subj, nil)})
}

type labelRequest struct {
	Name       string `json:"name"`
	Color      string `json:"color"`
	DivisionID *int64 `json:"division_id"`
}

func (s *Server) createLabel(c *gin.Context) {
	var req labelRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	id, err := s.labels.Create(c.Request.Context(), s.auditActor(c), subjectOf(currentUser(c)), label.Input{Name: req.Name, Color: req.Color, DivisionID: req.DivisionID})
	if err != nil {
		s.writeLabelError(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

func (s *Server) updateLabel(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req labelRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	if err := s.labels.Update(c.Request.Context(), s.auditActor(c), subjectOf(currentUser(c)), id, label.Input{Name: req.Name, Color: req.Color, DivisionID: req.DivisionID}); err != nil {
		s.writeLabelError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (s *Server) setLabelActive(active bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := pathID(c)
		if !ok {
			return
		}
		if err := s.labels.SetActive(c.Request.Context(), s.auditActor(c), subjectOf(currentUser(c)), id, active); err != nil {
			s.writeLabelError(c, err)
			return
		}
		c.Status(http.StatusNoContent)
	}
}

func (s *Server) deleteLabel(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	confirm, ok := bindDelete(c)
	if !ok {
		return
	}
	if err := s.labels.Delete(c.Request.Context(), s.auditActor(c), subjectOf(currentUser(c)), id, confirm); err != nil {
		s.writeLabelError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (s *Server) writeLabelError(c *gin.Context, err error) {
	var ve *apperr.Validation
	switch {
	case errors.As(err, &ve):
		writeError(c, http.StatusBadRequest, CodeBadRequest, ve.Message)
	case errors.Is(err, label.ErrNotFound):
		writeError(c, http.StatusNotFound, CodeNotFound, "Label tidak ditemukan.")
	case errors.Is(err, label.ErrForbidden):
		writeError(c, http.StatusForbidden, CodeForbidden, "Kamu hanya bisa mengelola label divisimu sendiri.")
	case errors.Is(err, label.ErrServiceNoDelete):
		writeError(c, http.StatusForbidden, CodeForbidden, "Akun layanan tidak bisa menghapus data. Hapus hanya oleh Direksi, Admin, atau Manajer.")
	case errors.Is(err, label.ErrNameTaken):
		writeError(c, http.StatusConflict, CodeConflict, "Nama label sudah dipakai.")
	default:
		s.internalError(c, err)
	}
}
