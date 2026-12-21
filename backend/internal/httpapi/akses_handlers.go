package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"

	"nvm-internal/internal/access"
	"nvm-internal/internal/akses"
	"nvm-internal/internal/apperr"
	"nvm-internal/internal/task"
)

// Permintaan izin lihat divisi lain (revisi 68, docs/akses.md bagian 5 dan 6). Semua rute di grup app, jadi
// sameOrigin, sesi, password sudah diganti, dan akun layanan hanya baca.

func (s *Server) aksesActor(c *gin.Context) akses.Actor {
	return akses.Actor{Sub: subjectOf(currentUser(c)), IP: clientAddr(c)}
}

func (s *Server) listAkses(c *gin.Context) {
	out, err := s.akses.List(c.Request.Context(), s.aksesActor(c))
	if err != nil {
		s.writeAksesError(c, err)
		return
	}
	borrows, err := s.tasks.ListBorrows(c.Request.Context(), taskActor(c))
	if err != nil {
		s.internalError(c, err)
		return
	}
	sub := s.viewer(c)
	c.JSON(http.StatusOK, gin.H{"mine": out.Mine, "incoming": out.Incoming, "borrows": borrows,
		"can_ask": access.CanAskAccess(sub), "can_decide": access.CanApproveAny(sub)})
}

func (s *Server) aksesTarget(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	out, err := s.akses.Target(c.Request.Context(), s.aksesActor(c), id)
	if err != nil {
		s.writeAksesError(c, err)
		return
	}
	c.JSON(http.StatusOK, out)
}

type aksesRequestBody struct {
	DivisionID int64         `json:"division_id"`
	Kinds      []access.Kind `json:"kinds"`
	Until      string        `json:"until"`
	Note       string        `json:"note"`
}

func (s *Server) createAksesRequest(c *gin.Context) {
	var req aksesRequestBody
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	ids, err := s.akses.Request(c.Request.Context(), s.aksesActor(c), akses.RequestInput{Division: req.DivisionID,
		Kinds: req.Kinds, Until: req.Until, Note: req.Note})
	if err != nil {
		s.writeAksesError(c, err)
		return
	}
	c.JSON(http.StatusCreated, gin.H{"ids": ids})
}

func (s *Server) cancelAksesRequest(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	if err := s.akses.Cancel(c.Request.Context(), s.aksesActor(c), id); err != nil {
		s.writeAksesError(c, err)
		return
	}
	c.Status(http.StatusNoContent)
}

// decideAkses: setujui, tolak (dengan alasan), atau cabut. Halaman peminta yang sedang terbuka dimuat ulang lewat
// access_changed.
func (s *Server) decideAkses(action string) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := pathID(c)
		if !ok {
			return
		}
		var body struct {
			Note string `json:"note"`
		}
		if action == "reject" {
			if err := c.ShouldBindJSON(&body); err != nil {
				writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
				return
			}
		}
		ctx, a := c.Request.Context(), s.aksesActor(c)
		var res akses.Result
		var err error
		if action == "revoke" {
			res, err = s.akses.Revoke(ctx, a, id)
		} else {
			res, err = s.akses.Decide(ctx, a, id, action == "approve", body.Note)
		}
		if err != nil {
			s.writeAksesError(c, err)
			return
		}
		s.accessChanged(res.Requester)
		c.Status(http.StatusNoContent)
	}
}

// decideBorrow: Manajer divisi PIC menyetujui atau menolak PIC pinjaman (revisi 68 P4). Papan realtime menerima task
// itu lewat taskEvent (liveTaskKey), jadi kartu langsung tampil di papan PIC yang baru disetujui.
func (s *Server) decideBorrow(approve bool) gin.HandlerFunc {
	return func(c *gin.Context) {
		id, err := strconv.ParseInt(c.Param("borrowId"), 10, 64)
		if err != nil || id <= 0 {
			writeError(c, http.StatusNotFound, CodeNotFound, "Permintaan PIC tidak ditemukan.")
			return
		}
		var body struct {
			Note string `json:"note"`
		}
		if !approve {
			if err := c.ShouldBindJSON(&body); err != nil {
				writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
				return
			}
		}
		res, err := s.tasks.DecideBorrow(c.Request.Context(), taskActor(c), id, approve, body.Note)
		if errors.Is(err, task.ErrBorrowNotFound) {
			writeError(c, http.StatusNotFound, CodeNotFound, "Permintaan PIC tidak ditemukan.")
			return
		}
		if err != nil {
			s.writeTaskError(c, err)
			return
		}
		c.Set(liveTaskKey, res.TaskID)
		c.Status(http.StatusNoContent)
	}
}

// accessChanged memberi tahu semua tab pengguna bahwa izin lihatnya berubah; Whiteboard yang terbuka diperiksa ulang.
// Izin koneksi diperbarui lebih dulu, supaya muat ulang yang dipicu pesan ini tidak melewatkan event berikutnya.
func (s *Server) accessChanged(userID int64) {
	grants := s.grantsOf(context.Background(), userID)
	s.live.regrant(userID, grants)
	s.hub.Regrant(userID, grants)
	s.publishAccessChanged(userID)
}

// publishAccessChanged: semua tab pengguna memuat ulang aturan lihatnya (/me) dan data yang sedang terbuka.
func (s *Server) publishAccessChanged(userID int64) {
	b, _ := json.Marshal(gin.H{"t": "access_changed"})
	s.live.publishTo(userID, b)
}

func (s *Server) writeAksesError(c *gin.Context, err error) {
	var ve *apperr.Validation
	var fe *akses.ForbiddenError
	switch {
	case errors.As(err, &ve):
		writeError(c, http.StatusBadRequest, CodeBadRequest, ve.Message)
	case errors.As(err, &fe):
		writeError(c, http.StatusForbidden, CodeForbidden, fe.Message)
	case errors.Is(err, akses.ErrNotFound):
		writeError(c, http.StatusNotFound, CodeNotFound, "Permintaan akses tidak ditemukan.")
	default:
		s.internalError(c, err)
	}
}

// RunAccessTicker: tiap putaran mencari izin yang habis sejak putaran sebelumnya (halaman pemiliknya dimuat ulang)
// dan mengirim pengingat sehari sebelum habis.
func (s *Server) RunAccessTicker(ctx context.Context, log *slog.Logger, every time.Duration) {
	last := s.now()
	t := time.NewTicker(every)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		now := s.now()
		users, err := s.akses.Tick(ctx, last, now)
		if err != nil {
			log.Warn("job izin akses", "err", err)
			continue
		}
		last = now
		for _, u := range users {
			s.accessChanged(u)
		}
	}
}
