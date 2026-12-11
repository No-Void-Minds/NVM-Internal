package httpapi

import (
	"net/http"
	"slices"
	"strings"

	"github.com/gin-gonic/gin"

	"nvm-internal/internal/access"
)

// requireRole dipasang setelah requireSession. Peran dibaca dari database lewat sesi, bukan dari
// isi token, sehingga perubahan peran langsung berlaku. Manajer memegang seluruh hak Admin (BR-07),
// jadi endpoint pengelolaan cukup memakai requireRole(access.RoleAdmin, access.RoleManager). Akun layanan
// lolos ke rute Admin untuk membaca; tulisannya ditahan serviceReadOnly (revisi 68).
func requireRole(roles ...access.Role) gin.HandlerFunc {
	return func(c *gin.Context) {
		u := currentUser(c)
		if slices.Contains(roles, u.Role) || (u.IsService && slices.Contains(roles, access.RoleAdmin)) {
			c.Next()
			return
		}
		writeError(c, http.StatusForbidden, CodeForbidden, "Kamu tidak punya akses ke fitur ini.")
	}
}

// serviceOwnPaths: tulisan akun layanan yang hanya menyentuh miliknya sendiri (profil, notifikasi, push, To Do).
var serviceOwnPaths = []string{"/api/me/", "/api/notifications/", "/api/push/", "/api/todos"}

// serviceReadOnly menahan semua tulisan akun layanan di satu tempat (revisi 68: cocom hanya lihat), jadi rute
// baru yang lupa memeriksa ReadOnly tetap tertutup.
func serviceReadOnly() gin.HandlerFunc {
	return func(c *gin.Context) {
		if !currentUser(c).IsService || c.Request.Method == http.MethodGet || c.Request.Method == http.MethodHead {
			c.Next()
			return
		}
		path := c.Request.URL.Path
		for _, p := range serviceOwnPaths {
			if strings.HasPrefix(path, p) {
				c.Next()
				return
			}
		}
		writeError(c, http.StatusForbidden, CodeForbidden, "Akun AI hanya bisa melihat.")
	}
}
