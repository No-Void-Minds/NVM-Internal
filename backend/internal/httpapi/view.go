package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"

	"nvm-internal/internal/access"
	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/task"
)

// CodeNoAccess: divisi lain tanpa izin lihat (revisi 68). Frontend memunculkan popup minta akses dari kode ini.
const CodeNoAccess = "no_access"

const viewerKey = "nvm.viewer"

// viewer: akun yang login beserta izin lihat yang berlaku, dibaca sekali per request. Galat baca izin berarti tanpa
// izin (gagal tertutup), bukan 500, supaya divisi sendiri tetap bisa dibuka.
func (s *Server) viewer(c *gin.Context) access.Subject {
	if v, ok := c.Get(viewerKey); ok {
		return v.(access.Subject)
	}
	u := currentUser(c)
	sub := subjectOf(u)
	if !access.SeesEverything(sub) {
		sub.Grants = s.sessionGrants(u)
	}
	c.Set(viewerKey, sub)
	return sub
}

// sessionGrants membaca izin yang ikut di query sesi (kolom grants GetSessionUser).
func (s *Server) sessionGrants(u sqlc.GetSessionUserRow) []access.Grant {
	var rows []struct {
		Kind     access.Kind `json:"kind"`
		Division int64       `json:"division"`
		Until    time.Time   `json:"until"`
	}
	if len(u.Grants) == 0 {
		return nil
	}
	if err := json.Unmarshal(u.Grants, &rows); err != nil {
		s.log.Warn("baca izin lihat sesi", "err", err, "user", u.ID)
		return nil
	}
	out := make([]access.Grant, len(rows))
	for i, r := range rows {
		out[i] = access.Grant{Kind: r.Kind, Division: r.Division, Until: r.Until}
	}
	return out
}

func (s *Server) grantsOf(ctx context.Context, userID int64) []access.Grant {
	rows, err := sqlc.New(s.pool).ListActiveGrants(ctx, userID)
	if err != nil {
		s.log.Warn("baca izin lihat", "err", err, "user", userID)
		return nil
	}
	out := make([]access.Grant, len(rows))
	for i, r := range rows {
		out[i] = access.Grant{Kind: access.Kind(r.Kind), Division: r.DivisionID, Until: r.Until.Time}
	}
	return out
}

// taskViewer: aturan lihat task pelaku. Manajer juga melihat task divisi lain yang meminjam PIC dari divisinya.
func (s *Server) taskViewer(c *gin.Context) task.Viewer {
	sub := s.viewer(c)
	now := s.now()
	all, td := access.VisibleDivisions(sub, access.KindTask, now)
	_, ad := access.VisibleDivisions(sub, access.KindArsip, now)
	v := task.Viewer{ID: sub.ID, All: all, TaskDivisions: td, ArsipDivisions: ad, OwnDivision: sub.Division}
	if sub.Role == access.RoleManager && !sub.Service {
		v.LeadDivision = sub.Division
	}
	return v
}

type noAccessBody struct {
	Code     string      `json:"code"`
	Message  string      `json:"message"`
	Kind     access.Kind `json:"kind"`
	Division idName      `json:"division"`
}

// writeNoAccess: 403 untuk filter atau papan divisi lain tanpa izin, membawa jenis dan divisi supaya frontend bisa
// langsung membuka popup minta akses.
func (s *Server) writeNoAccess(c *gin.Context, k access.Kind, division int64) {
	name, err := sqlc.New(s.pool).GetDivisionName(c.Request.Context(), division)
	if err != nil {
		writeError(c, http.StatusNotFound, CodeNotFound, "Divisi tidak ditemukan.")
		return
	}
	c.AbortWithStatusJSON(http.StatusForbidden, gin.H{"error": noAccessBody{Code: CodeNoAccess,
		Message: "Kamu belum punya akses melihat " + kindLabel[k] + " divisi " + name + ".", Kind: k,
		Division: idName{ID: division, Name: name}}})
}

var kindLabel = map[access.Kind]string{
	access.KindTask: "Task", access.KindArsip: "Arsip", access.KindAktivitas: "Aktivitas",
	access.KindTimeline: "Timeline", access.KindWhiteboard: "Whiteboard",
}

// visibleDivision memeriksa filter ?division= sebuah halaman. Tanpa filter: yang melihat semua divisi mendapat nil
// (semua), yang lain divisinya sendiri. Divisi lain tanpa izin dijawab 403 no_access; ok false berarti jawaban sudah
// dikirim.
func (s *Server) visibleDivision(c *gin.Context, k access.Kind) (*int64, bool) {
	division, ok := queryID(c, "division")
	if !ok {
		return nil, false
	}
	sub := s.viewer(c)
	if division == nil {
		// Direksi tidak punya tampilan semua divisi di Timeline (revisi 73 keputusan 5): bawaannya divisi Direksi.
		if access.SeesAll(sub, k) && !(k == access.KindTimeline && access.IsDireksi(sub)) {
			return nil, true
		}
		return sub.Division, true
	}
	if !access.CanSee(sub, k, *division, s.now()) {
		s.writeNoAccess(c, k, *division)
		return nil, false
	}
	return division, true
}

// filterDivision: seperti visibleDivision, tetapi tanpa filter tetap nil. Papan dan Arsip memakai ini karena aturan
// lihatnya sudah ada di query (termasuk task terkait dari divisi lain).
func (s *Server) filterDivision(c *gin.Context, k access.Kind) (*int64, bool) {
	division, ok := queryID(c, "division")
	if !ok || division == nil {
		return division, ok
	}
	if !access.CanSee(s.viewer(c), k, *division, s.now()) {
		s.writeNoAccess(c, k, *division)
		return nil, false
	}
	return division, true
}

// requireTaskVisible dipasang di semua rute /tasks/:id. Task yang tidak terlihat dijawab 404, bukan 403, supaya
// keberadaan task divisi lain tidak bocor lewat nomor T-xxxx yang berurutan.
func (s *Server) requireTaskVisible() gin.HandlerFunc {
	return func(c *gin.Context) {
		id, ok := taskID(c)
		if !ok {
			return
		}
		v := s.taskViewer(c)
		if v.All {
			c.Next()
			return
		}
		row, err := sqlc.New(s.pool).GetTaskVisibility(c.Request.Context(), sqlc.GetTaskVisibilityParams{
			ID: id, TaskDivisions: v.TaskDivisions, ArsipDivisions: v.ArsipDivisions, ViewerID: v.ID,
			LeadDivision: int8Ptr64(v.LeadDivision), OwnDivision: int8Ptr64(v.OwnDivision),
		})
		if err != nil || !row.Visible {
			if err != nil && !errors.Is(err, pgx.ErrNoRows) {
				s.internalError(c, err)
				return
			}
			writeError(c, http.StatusNotFound, CodeNotFound, "Task tidak ditemukan.")
			return
		}
		c.Next()
	}
}

func int8Ptr64(v *int64) pgtype.Int8 {
	if v == nil {
		return pgtype.Int8{}
	}
	return pgtype.Int8{Int64: *v, Valid: true}
}
