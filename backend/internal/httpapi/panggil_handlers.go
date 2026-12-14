package httpapi

import (
	"errors"
	"net/http"
	"strconv"

	"github.com/gin-gonic/gin"

	"nvm-internal/internal/apperr"
	"nvm-internal/internal/panggil"
)

func panggilActor(c *gin.Context) panggil.Actor {
	return panggil.Actor{Sub: subjectOf(currentUser(c)), IP: clientAddr(c)}
}

// panggilTargets: GET /panggil/targets?division=<id>. Division hanya dipakai Direksi dan Admin.
func (s *Server) panggilTargets(c *gin.Context) {
	division, ok := queryID(c, "division")
	if !ok {
		return
	}
	out, err := s.panggil.Targets(c.Request.Context(), panggilActor(c), division)
	if err != nil {
		s.writePanggilError(c, err)
		return
	}
	c.JSON(http.StatusOK, out)
}

type panggilRequest struct {
	DivisionID *int64  `json:"division_id"`
	UserIDs    []int64 `json:"user_ids"`
	Everyone   bool    `json:"everyone"`
	Message    string  `json:"message"`
}

func (s *Server) sendPanggil(c *gin.Context) {
	var req panggilRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	res, err := s.panggil.Call(c.Request.Context(), panggilActor(c), panggil.Input{
		Division: req.DivisionID, UserIDs: req.UserIDs, Everyone: req.Everyone, Message: req.Message,
	})
	if err != nil {
		s.writePanggilError(c, err)
		return
	}
	c.JSON(http.StatusCreated, res)
}

func (s *Server) writePanggilError(c *gin.Context, err error) {
	var ve *apperr.Validation
	var fe *panggil.ForbiddenError
	var le *panggil.LimitError
	switch {
	case errors.As(err, &ve):
		writeError(c, http.StatusBadRequest, CodeBadRequest, ve.Message)
	case errors.As(err, &fe):
		writeError(c, http.StatusForbidden, CodeForbidden, fe.Message)
	case errors.As(err, &le):
		c.Header("Retry-After", strconv.Itoa(le.RetryAfter))
		writeError(c, http.StatusTooManyRequests, CodeTooManyRequests, le.Message)
	case errors.Is(err, panggil.ErrNoDivision):
		writeError(c, http.StatusNotFound, CodeNotFound, "Divisi tidak ditemukan atau sudah nonaktif.")
	default:
		s.internalError(c, err)
	}
}
