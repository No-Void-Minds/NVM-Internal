package httpapi

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"

	"nvm-internal/internal/task"
)

type updateTaskRequest struct {
	Version     int32            `json:"version"`
	Title       string           `json:"title"`
	Description string           `json:"description"`
	Urgency     string           `json:"urgency"`
	PICIDs      []int64          `json:"pic_ids"`
	Subtasks    []subtaskRequest `json:"subtasks"`
	StartDate   string           `json:"start_date"`
	DueDate     string           `json:"due_date"`
	Schedule    *scheduleRequest `json:"schedule"`
}

func (s *Server) updateTask(c *gin.Context) {
	id, ok := taskID(c)
	if !ok {
		return
	}
	var req updateTaskRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	v, err := s.tasks.Update(c.Request.Context(), taskActor(c), id, task.UpdateInput{
		Version:     req.Version,
		Title:       req.Title,
		Description: req.Description,
		Urgency:     req.Urgency,
		PICIDs:      req.PICIDs,
		Subtasks:    subtaskInputs(req.Subtasks),
		StartDate:   req.StartDate,
		DueDate:     req.DueDate,
		Schedule:    req.Schedule.input(),
	})
	if err != nil {
		s.writeTaskError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"version": v})
}

type taskLabelsRequest struct {
	Version  int32   `json:"version"`
	LabelIDs []int64 `json:"label_ids"`
}

func (s *Server) setTaskLabels(c *gin.Context) {
	id, ok := taskID(c)
	if !ok {
		return
	}
	var req taskLabelsRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	v, err := s.tasks.SetLabels(c.Request.Context(), taskActor(c), id, req.Version, req.LabelIDs)
	if errors.Is(err, task.ErrLabelOutOfScope) {
		writeError(c, http.StatusForbidden, CodeForbidden, task.MsgLabelOtherDivision)
		return
	}
	if err != nil {
		s.writeTaskError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"version": v})
}

type deliverableLinkRequest struct {
	Version int32  `json:"version"`
	URL     string `json:"url"`
}

func (s *Server) addDeliverableLink(c *gin.Context) {
	id, ok := taskID(c)
	if !ok {
		return
	}
	var req deliverableLinkRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	linkID, v, err := s.tasks.AddDeliverableLink(c.Request.Context(), taskActor(c), id, req.Version, req.URL)
	if err != nil {
		s.writeTaskError(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"version": v, "id": linkID})
}

// removeDeliverableLink membaca versi dari query string, sama dengan deleteTask.
func (s *Server) removeDeliverableLink(c *gin.Context) {
	id, ok := taskID(c)
	if !ok {
		return
	}
	linkID, err := strconv.ParseInt(c.Param("linkId"), 10, 64)
	if err != nil || linkID <= 0 {
		writeError(c, http.StatusNotFound, CodeNotFound, "Tautan tidak ditemukan.")
		return
	}
	v, err := strconv.ParseInt(c.Query("version"), 10, 32)
	if err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Versi task wajib dikirim.")
		return
	}
	next, err := s.tasks.RemoveDeliverableLink(c.Request.Context(), taskActor(c), id, int32(v), linkID)
	if err != nil {
		s.writeTaskError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"version": next})
}

// deleteTask membaca versi dari query string (?version=3), karena sebagian klien membuang body pada DELETE.
func (s *Server) deleteTask(c *gin.Context) {
	id, ok := taskID(c)
	if !ok {
		return
	}
	v, err := strconv.ParseInt(c.Query("version"), 10, 32)
	if err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Versi task wajib dikirim.")
		return
	}
	// stop_series=true ikut menghentikan seri (revisi 31); hak diperiksa di service.
	del := s.tasks.Delete
	if c.Query("stop_series") == "true" {
		del = s.tasks.DeleteAndStopSeries
	}
	if err := del(c.Request.Context(), taskActor(c), id, int32(v)); err != nil {
		s.writeTaskError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// stopSeries menghentikan pengulangan task ini (revisi 19). Kemunculan yang sudah ada tidak berubah.
func (s *Server) stopSeries(c *gin.Context) {
	id, ok := taskID(c)
	if !ok {
		return
	}
	if err := s.tasks.StopSeries(c.Request.Context(), taskActor(c), id); err != nil {
		s.writeTaskError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}
