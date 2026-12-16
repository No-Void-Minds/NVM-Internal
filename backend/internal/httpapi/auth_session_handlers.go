package httpapi

import (
	"net/http"

	"github.com/gin-gonic/gin"
	"github.com/jackc/pgx/v5"

	"nvm-internal/internal/access"
	"nvm-internal/internal/audit"
	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/task"
)

func (s *Server) me(c *gin.Context) {
	u := currentUser(c)
	ids, err := sqlc.New(s.pool).ListServiceUserIDs(c.Request.Context())
	if err != nil {
		s.internalError(c, err)
		return
	}
	sub := s.viewer(c)
	all, divisions := access.ModifyScope(sub)
	grants := make([]grantJSON, len(sub.Grants))
	for i, g := range sub.Grants {
		grants[i] = grantJSON{Kind: g.Kind, Division: g.Division, Until: g.Until}
	}
	kinds := []access.Kind{}
	for _, k := range access.Kinds {
		if access.SeesAll(sub, k) {
			kinds = append(kinds, k)
		}
	}
	roles := []string{}
	for _, r := range access.AssignableRoles(sub) {
		roles = append(roles, string(r))
	}
	c.JSON(http.StatusOK, gin.H{"user": sessionUser{
		ID:                 u.ID,
		Name:               u.Name,
		Username:           u.Username,
		Role:               string(u.Role),
		DivisionID:         sub.Division,
		DivisionName:       u.DivisionName,
		JobTitle:           textPtr(u.JobTitle),
		AvatarID:           avatarID(u.AvatarID),
		MustChangePassword: u.MustChangePassword,
		CanCreateTask:      task.CanCreateTask(taskRole(u.Role, u.IsService)),
		CanEditBrief:       task.CanEditBrief(taskRole(u.Role, u.IsService)),
		TaskRole:           string(taskRole(u.Role, u.IsService)),
		IsService:          u.IsService,
		ServiceIDs:         ids,
		ModifyAll:          all,
		ModifyDivisions:    divisions,
		AssignableRoles:    roles,
		SeesAll:            access.SeesEverything(sub),
		CanSeeHub:          access.CanSeeHub(sub),
		SeesAllKinds:       kinds,
		CanSeeStatus:       access.CanSeeStatus(sub),
		CanSeeAktivitas:    !access.NoAktivitas(sub),
		CanAskAccess:       access.CanAskAccess(sub),
		CanDecideAccess:    access.CanApproveAny(sub),
		Grants:             grants,
	}})
}

// logout menaikkan token_version, jadi sesi di semua perangkat berakhir (keputusan Sprint 1).
func (s *Server) logout(c *gin.Context) {
	u := currentUser(c)
	ctx := c.Request.Context()

	err := pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		if _, err := q.BumpTokenVersion(ctx, u.ID); err != nil {
			return err
		}
		return audit.UserEvent(ctx, q, &u.ID, "logout", clientAddr(c), nil)
	})
	if err != nil {
		s.internalError(c, err)
		return
	}

	s.clearSessionCookie(c)
	c.Status(http.StatusNoContent)
}

// noStore dipasang di grup /api sebelum pengecekan sesi, supaya jawaban 401 dan 403 (termasuk verify untuk
// Caddy) juga tidak disimpan cache mana pun.
func noStore() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("Cache-Control", "no-store")
		c.Next()
	}
}

// verify dipanggil Caddy (forward_auth) untuk dashboard dan studio di PC tim (revisi 5). 401 dan 403 sudah dijawab
// requireSession dan requirePasswordChanged; sampai di sini berarti sesi sah dan password sudah diganti.
func (s *Server) verify(c *gin.Context) {
	// Username untuk log Caddy; bukan rahasia dan sudah terlihat di aplikasi.
	c.Header("X-NVM-User", currentUser(c).Username)
	c.Status(http.StatusNoContent)
}
