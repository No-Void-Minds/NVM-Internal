package httpapi

import (
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/task"
)

// Permintaan "Minta dicek" dan "Minta dihapus" (revisi 64 N2). Hak dicek di service; tanggapan detail task membawa
// can_request dan can_resolve supaya frontend tidak menghitung aturannya sendiri.

type taskRequestItem struct {
	ID             int64      `json:"id"`
	Kind           string     `json:"kind"`
	Status         string     `json:"status"`
	Reason         string     `json:"reason"`
	ResolveNote    *string    `json:"resolve_note"`
	RequestedBy    idName     `json:"requested_by"`
	ResolvedByName *string    `json:"resolved_by_name"`
	CreatedAt      time.Time  `json:"created_at"`
	ResolvedAt     *time.Time `json:"resolved_at"`
	CanResolve     bool       `json:"can_resolve"`
}

type requestBody struct {
	Kind   string `json:"kind"`
	Reason string `json:"reason"`
}

func (s *Server) createTaskRequest(c *gin.Context) {
	id, ok := taskID(c)
	if !ok {
		return
	}
	var req requestBody
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	rid, err := s.tasks.CreateRequest(c.Request.Context(), taskActor(c), id, req.Kind, req.Reason)
	if err != nil {
		s.writeTaskError(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"id": rid})
}

func (s *Server) rejectTaskRequest(c *gin.Context) {
	id, ok := taskID(c)
	if !ok {
		return
	}
	rid, err := strconv.ParseInt(c.Param("requestId"), 10, 64)
	if err != nil || rid < 1 {
		writeError(c, http.StatusNotFound, CodeNotFound, "Permintaan tidak ditemukan.")
		return
	}
	var req requestBody
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	if err := s.tasks.RejectRequest(c.Request.Context(), taskActor(c), id, rid, req.Reason); err != nil {
		s.writeTaskError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// requestItems menyusun daftar permintaan untuk detail task. canResolve sudah dihitung dari pelaku sesudah On.
func requestItems(rows []sqlc.ListTaskRequestsRow, canResolve bool) []taskRequestItem {
	out := make([]taskRequestItem, 0, len(rows))
	for _, r := range rows {
		item := taskRequestItem{
			ID: r.ID, Kind: r.Kind, Status: r.Status, Reason: r.Reason, ResolveNote: textPtr(r.ResolveNote),
			RequestedBy: idName{ID: r.RequestedBy, Name: r.RequestedByName}, ResolvedByName: textPtr(r.ResolvedByName),
			CreatedAt: r.CreatedAt.Time, ResolvedAt: timePtr(r.ResolvedAt),
			CanResolve: canResolve && r.Status == "open",
		}
		out = append(out, item)
	}
	return out
}

// canRequestKinds: jenis permintaan yang masih bisa dikirim pelaku (yang sudah terbuka darinya tidak ditawarkan).
func canRequestKinds(rows []sqlc.ListTaskRequestsRow, actorID int64, allowed bool) []string {
	out := []string{}
	if !allowed {
		return out
	}
	for _, kind := range []string{task.RequestCheck, task.RequestDelete} {
		open := false
		for _, r := range rows {
			if r.Kind == kind && r.Status == "open" && r.RequestedBy == actorID {
				open = true
			}
		}
		if !open {
			out = append(out, kind)
		}
	}
	return out
}
