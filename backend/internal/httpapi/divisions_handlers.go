package httpapi

import (
	"net/http"

	"github.com/gin-gonic/gin"

	"nvm-internal/internal/access"
)

type divisionItem struct {
	ID          int64  `json:"id"`
	Name        string `json:"name"`
	IsActive    bool   `json:"is_active"`
	Deleted     bool   `json:"deleted"`
	ActiveUsers int32  `json:"active_users"`
	// CanDelete (revisi 66): divisi nonaktif, pelaku pengelola divisi manusia. Syarat akun dan task dicek saat hapus.
	CanDelete bool `json:"can_delete"`
	// IsDireksi (revisi 73): divisi khusus Direksi, tidak bisa dinonaktifkan dan bukan pilihan untuk akun lain.
	IsDireksi bool `json:"is_direksi"`
}

// listDivisions terbuka untuk semua akun yang sudah masuk, karena daftar divisi dipakai
// juga sebagai filter di Papan Task dan Arsip (Sprint 4 dan 6).
func (s *Server) listDivisions(c *gin.Context) {
	rows, err := s.accounts.ListDivisions(c.Request.Context())
	if err != nil {
		s.internalError(c, err)
		return
	}
	subj := subjectOf(currentUser(c))
	manages := access.CanManageDivisions(subj) && !subj.Service
	items := make([]divisionItem, 0, len(rows))
	for _, r := range rows {
		items = append(items, divisionItem{ID: r.ID, Name: r.Name, IsActive: r.IsActive, Deleted: r.Deleted,
			ActiveUsers: r.ActiveUsers, CanDelete: manages && !r.IsActive && !r.Deleted, IsDireksi: r.IsDireksi})
	}
	c.JSON(http.StatusOK, gin.H{"divisions": items})
}

type divisionRequest struct {
	Name string `json:"name"`
}

func (s *Server) createDivision(c *gin.Context) {
	var req divisionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	id, err := s.accounts.CreateDivision(c.Request.Context(), s.actor(c), req.Name)
	if err != nil {
		s.writeAccountError(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

func (s *Server) renameDivision(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req divisionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	if err := s.accounts.RenameDivision(c.Request.Context(), s.actor(c), id, req.Name); err != nil {
		s.writeAccountError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

func (s *Server) setDivisionActive(active bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := pathID(c)
		if !ok {
			return
		}
		if err := s.accounts.SetDivisionActive(c.Request.Context(), s.actor(c), id, active); err != nil {
			s.writeAccountError(c, err)
			return
		}
		c.Status(http.StatusNoContent)
	}
}

func (s *Server) deleteDivision(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	confirm, ok := bindDelete(c)
	if !ok {
		return
	}
	if err := s.accounts.DeleteDivision(c.Request.Context(), s.actor(c), id, confirm); err != nil {
		s.writeAccountError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

type dashboardRequest struct {
	URL string `json:"url"`
}

// divisionDashboard dan setDivisionDashboard (revisi 77) ada di grup app, bukan manage, karena Direksi juga berhak
// untuk divisi Direksi. Haknya dicek di account.Service.
func (s *Server) divisionDashboard(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	v, err := s.accounts.DivisionDashboard(c.Request.Context(), s.actor(c), id)
	if err != nil {
		s.writeAccountError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"url": v})
}

func (s *Server) setDivisionDashboard(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req dashboardRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	v, err := s.accounts.SetDivisionDashboard(c.Request.Context(), s.actor(c), id, req.URL)
	if err != nil {
		s.writeAccountError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"url": v})
}
