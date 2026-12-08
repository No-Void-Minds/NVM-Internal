package httpapi

import (
	"github.com/gin-gonic/gin"

	"nvm-internal/internal/access"
	"nvm-internal/internal/account"
	"nvm-internal/internal/audit"
	"nvm-internal/internal/db/sqlc"
)

// subjectOf: akun yang login dalam bentuk yang dipahami paket access (revisi 63).
func subjectOf(u sqlc.GetSessionUserRow) access.Subject {
	var division *int64
	if u.DivisionID.Valid {
		d := u.DivisionID.Int64
		division = &d
	}
	return access.Subject{ID: u.ID, Role: u.Role, Division: division, Service: u.IsService}
}

// moduleRole: peran untuk aturan task, Aktivitas, Timeline, dan Whiteboard sampai modul itu pindah ke aturan per
// divisi (tahap O2 sampai O4). Lihat access.ModuleRole.
func moduleRole(c *gin.Context) access.Role {
	return access.ModuleRole(currentUser(c).Role)
}

func (s *Server) actor(c *gin.Context) account.Actor {
	sub := subjectOf(currentUser(c))
	return account.Actor{ID: sub.ID, IP: clientAddr(c), Role: sub.Role, Division: sub.Division, Service: sub.Service}
}

// auditActor untuk servis yang hanya butuh pelaku audit log (label).
func (s *Server) auditActor(c *gin.Context) audit.Actor {
	u := currentUser(c)
	return audit.Actor{ID: u.ID, IP: clientAddr(c), Service: u.IsService}
}
