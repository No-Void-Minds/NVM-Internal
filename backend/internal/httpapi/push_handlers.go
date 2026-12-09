package httpapi

import (
	"net/http"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"nvm-internal/internal/db/sqlc"
	"nvm-internal/internal/push"
)

// Langganan Web Push per perangkat (revisi 64, docs/notifikasi.md bagian 4 dan 5). Endpoint adalah URL rahasia
// milik layanan push: tidak pernah dikirim balik ke klien, dicetak ke log, atau dicatat ke audit.

const pushOffMessage = "Notifikasi perangkat belum diaktifkan di server."

// pushKey menjawab 200 juga saat VAPID kosong: aplikasi memanggilnya di setiap muat halaman (ajakan dan Profil), dan
// 404 di sana tercatat browser sebagai galat console walaupun klien menanganinya (uji-wss, gerbang O6).
func (s *Server) pushKey(c *gin.Context) {
	if s.push == nil {
		c.JSON(http.StatusOK, gin.H{"enabled": false})
		return
	}
	c.JSON(http.StatusOK, gin.H{"enabled": true, "key": s.push.PublicKey()})
}

type pushDevice struct {
	ID         int64     `json:"id"`
	Label      string    `json:"label"`
	CreatedAt  time.Time `json:"created_at"`
	LastSeenAt time.Time `json:"last_seen_at"`
}

func (s *Server) listPushSubscriptions(c *gin.Context) {
	rows, err := sqlc.New(s.pool).ListPushSubscriptions(c.Request.Context(), currentUser(c).ID)
	if err != nil {
		s.internalError(c, err)
		return
	}
	out := make([]pushDevice, 0, len(rows))
	for _, r := range rows {
		out = append(out, pushDevice{ID: r.ID, Label: r.DeviceLabel, CreatedAt: r.CreatedAt.Time, LastSeenAt: r.LastSeenAt.Time})
	}
	c.JSON(http.StatusOK, gin.H{"items": out})
}

type pushSubscriptionBody struct {
	Endpoint string `json:"endpoint"`
	Keys     struct {
		P256dh string `json:"p256dh"`
		Auth   string `json:"auth"`
	} `json:"keys"`
}

// savePushSubscription membuat atau memperbarui langganan perangkat ini, juga dipanggil setiap aplikasi dibuka
// supaya last_seen_at dan endpoint yang berganti ikut tercatat. Jawabannya id, supaya klien tahu perangkatnya
// sendiri di daftar tanpa endpoint dikirim balik.
func (s *Server) savePushSubscription(c *gin.Context) {
	if s.push == nil {
		writeError(c, http.StatusNotFound, CodeNotFound, pushOffMessage)
		return
	}
	var req pushSubscriptionBody
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian tidak terbaca.")
		return
	}
	if err := push.ValidEndpoint(req.Endpoint, s.push.TestHosts()); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, err.Error())
		return
	}
	if err := push.ValidKeys(req.Keys.P256dh, req.Keys.Auth); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, err.Error())
		return
	}
	id, err := sqlc.New(s.pool).UpsertPushSubscription(c.Request.Context(), sqlc.UpsertPushSubscriptionParams{
		UserID: currentUser(c).ID, Endpoint: req.Endpoint, P256dh: req.Keys.P256dh, Auth: req.Keys.Auth,
		DeviceLabel: deviceLabel(c.GetHeader("User-Agent")),
	})
	if err != nil {
		s.internalError(c, err)
		return
	}
	c.JSON(http.StatusOK, gin.H{"id": id})
}

func (s *Server) deletePushSubscription(c *gin.Context) {
	id, ok := pathID(c)
	if !ok {
		return
	}
	n, err := sqlc.New(s.pool).DeleteMyPushSubscription(c.Request.Context(), sqlc.DeleteMyPushSubscriptionParams{
		ID: id, UserID: currentUser(c).ID,
	})
	if err != nil {
		s.internalError(c, err)
		return
	}
	// Perangkat orang lain dijawab 404 seperti yang tidak ada, supaya id tidak bisa ditebak.
	if n == 0 {
		writeError(c, http.StatusNotFound, CodeNotFound, "Perangkat tidak ditemukan.")
		return
	}
	c.Status(http.StatusNoContent)
}

// deviceLabel: nama perangkat yang bisa dikenali di Profil, mis. "Edge di Windows". Urutan cek penting: User-Agent
// Edge dan Opera juga memuat "Chrome", dan Chrome memuat "Safari".
func deviceLabel(ua string) string {
	browser := "Browser"
	for _, b := range [][2]string{{"Edg/", "Edge"}, {"OPR/", "Opera"}, {"Firefox/", "Firefox"}, {"Chrome/", "Chrome"}, {"Safari/", "Safari"}} {
		if strings.Contains(ua, b[0]) {
			browser = b[1]
			break
		}
	}
	os := "perangkat lain"
	for _, o := range [][2]string{{"Windows", "Windows"}, {"Android", "Android"}, {"iPhone", "iOS"}, {"iPad", "iPadOS"}, {"Mac OS X", "macOS"}, {"Linux", "Linux"}} {
		if strings.Contains(ua, o[0]) {
			os = o[1]
			break
		}
	}
	return browser + " di " + os
}
