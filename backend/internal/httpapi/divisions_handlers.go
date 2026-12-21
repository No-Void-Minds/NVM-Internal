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
	// IsDireksi (revisi 73): divisi direksi, hanya untuk akun Direksi dan Sekretaris. CanManage (revisi 78 e2): nama,
	// status, dan hapus divisi ini boleh diubah pelaku; divisi direksi hanya oleh Admin dan Direksi.
	IsDireksi bool `json:"is_direksi"`
	CanManage bool `json:"can_manage"`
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
		can := manages && (!r.IsDireksi || access.CanManageDireksiDivisions(subj))
		items = append(items, divisionItem{ID: r.ID, Name: r.Name, IsActive: r.IsActive, Deleted: r.Deleted,
			ActiveUsers: r.ActiveUsers, CanDelete: can && !r.IsActive && !r.Deleted, IsDireksi: r.IsDireksi,
			CanManage: can})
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

// Revisi 78: bagian "Divisi direksi" di Pengaturan. Hak dicek di service.
func (s *Server) listDireksiDivisions(c *gin.Context) {
	rows, err := s.accounts.DireksiDivisions(c.Request.Context(), s.actor(c))
	if err != nil {
		s.writeAccountError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"divisions": rows, "can_create": access.CanManageDireksiDivisions(s.viewer(c))})
}

func (s *Server) createDireksiDivision(c *gin.Context) {
	var req divisionRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	id, err := s.accounts.CreateDireksiDivision(c.Request.Context(), s.actor(c), req.Name)
	if err != nil {
		s.writeAccountError(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": id})
}

type direksiViewsRequest struct {
	DivisionIDs []int64 `json:"division_ids"`
}

func (s *Server) setDireksiViews(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	var req direksiViewsRequest
	if err := c.ShouldBindJSON(&req); err != nil || req.DivisionIDs == nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	members, views, err := s.accounts.SetDireksiViews(c.Request.Context(), s.actor(c), id, req.DivisionIDs)
	if err != nil {
		s.writeAccountError(c, err)
		return
	}
	// Koneksi task realtime menyimpan aturan lihat saat dibuka; daftar baru langsung berlaku, termasuk pengurangan.
	for _, m := range members {
		s.live.resee(m, views)
		s.publishAccessChanged(m)
	}
	c.JSON(http.StatusOK, gin.H{"views": views})
}
