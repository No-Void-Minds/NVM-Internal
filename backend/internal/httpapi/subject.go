package httpapi

import (
	"github.com/gin-gonic/gin"

	"nvm-internal/internal/access"
	"nvm-internal/internal/account"
	"nvm-internal/internal/audit"
	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/task"
)

// subjectOf: akun yang login dalam bentuk yang dipahami paket access (revisi 63).
func subjectOf(u sqlc.GetSessionUserRow) access.Subject {
	var division *int64
	if u.DivisionID.Valid {
		d := u.DivisionID.Int64
		division = &d
	}
	return access.Subject{ID: u.ID, Role: u.Role, Division: division, Service: u.IsService, Sees: u.DireksiSees,
		Peers: u.DireksiPeers}
}

// taskRole: peran dasar di modul task (revisi 63 O2). Admin, Direksi, Manajer, dan SPV memimpin (aturan Manajer);
// haknya per task diturunkan task.Actor.On dari divisi task. Admin tanpa divisi, jadi memimpin semua divisi (revisi
// 73 keputusan 1); Direksi hanya divisi Direksi. Akun layanan hanya membaca (task.RoleAdmin, revisi 68).
func taskRole(r access.Role, service bool) task.Role {
	if service {
		return task.RoleAdmin
	}
	if r == access.RoleStaff {
		return task.RoleStaff
	}
	return task.RoleManager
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
