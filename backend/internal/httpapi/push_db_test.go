package httpapi

import (
	"context"
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"

	"nvm-internal/internal/config"
	"nvm-internal/internal/push"
	"nvm-internal/internal/testdb"
)

const pushTestHost = "127.0.0.1:9443"

func startPushServer(t *testing.T) liveServer {
	t.Helper()
	gin.SetMode(gin.TestMode)
	pool := testdb.Pool(t)
	division := testdb.Division(t, pool, "Marketing", true)
	private, public, err := push.GenerateKeys()
	if err != nil {
		t.Fatal(err)
	}
	cfg := config.Config{
		AppEnv: "test", JWTSecret: strings.Repeat("x", 32), StorageDir: t.TempDir(),
		VAPIDPublicKey: public, VAPIDPrivateKey: config.Secret(private), VAPIDSubject: "mailto:admin@example.test",
		PushTestHosts: []string{pushTestHost},
	}
	r, err := NewRouter(slog.New(slog.NewTextHandler(io.Discard, nil)), pool, cfg)
	if err != nil {
		t.Fatal(err)
	}
	srv := httptest.NewServer(r)
	t.Cleanup(srv.Close)
	return liveServer{srv: srv, pool: pool, division: division}
}

func pushBody(endpoint string) string {
	k, _ := ecdh.P256().GenerateKey(rand.Reader)
	auth := make([]byte, 16)
	_, _ = rand.Read(auth)
	enc := base64.RawURLEncoding.EncodeToString
	return fmt.Sprintf(`{"endpoint":%q,"keys":{"p256dh":%q,"auth":%q}}`, endpoint, enc(k.PublicKey().Bytes()), enc(auth))
}

// Revisi 64 N3: langganan push per perangkat. Endpoint divalidasi, tidak pernah dikirim balik, berpindah pemilik
// di PC bersama, hanya bisa dihapus pemiliknya, dan ikut terhapus saat sesi akun berakhir.
func TestLanggananPush(t *testing.T) {
	s := startPushServer(t)
	ctx := context.Background()
	testdb.User(t, s.pool, "manajer.a", "manager", s.division, true)
	aID := testdb.User(t, s.pool, "staf.a", "staff", s.division, true)
	bID := testdb.User(t, s.pool, "staf.b", "staff", s.division, true)
	manager := s.login(t, "manajer.a", testdb.Password)
	a := s.login(t, "staf.a", testdb.Password)
	b := s.login(t, "staf.b", testdb.Password)
	count := func(user int64) int {
		var n int
		if err := s.pool.QueryRow(ctx, `SELECT count(*) FROM push_subscriptions WHERE user_id = $1`, user).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}

	var key struct {
		Enabled bool   `json:"enabled"`
		Key     string `json:"key"`
	}
	if code := s.sendJSON(t, a, http.MethodGet, "/api/push/key", "", &key); code != 200 || !key.Enabled || key.Key == "" {
		t.Fatalf("kunci publik: %d %v %q", code, key.Enabled, key.Key)
	}

	endpoint := "https://" + pushTestHost + "/push/rahasia-1"
	var saved struct {
		ID int64 `json:"id"`
	}
	if code := s.sendJSON(t, a, http.MethodPut, "/api/push/subscriptions", pushBody(endpoint), &saved); code != 200 || saved.ID == 0 {
		t.Fatalf("daftar: %d", code)
	}
	code, list := s.rawSend(t, a, http.MethodGet, "/api/push/subscriptions", "")
	if code != 200 || !strings.Contains(list, fmt.Sprintf(`"id":%d`, saved.ID)) || strings.Contains(list, "rahasia") {
		t.Fatalf("daftar perangkat: %d %s", code, list)
	}

	for _, c := range []struct{ body, msg string }{
		{pushBody("https://evil.example.test/push/x"), "Layanan notifikasi browser ini tidak dikenal."},
		{pushBody("http://" + pushTestHost + "/push/x"), "Layanan notifikasi browser ini tidak dikenal."},
		{`{"endpoint":"https://fcm.googleapis.com/fcm/send/x","keys":{"p256dh":"AAAA","auth":"AAAA"}}`, "Kunci langganan dari browser tidak valid."},
	} {
		if code, body := s.rawSend(t, a, http.MethodPut, "/api/push/subscriptions", c.body); code != 400 || !strings.Contains(body, c.msg) {
			t.Errorf("isian salah: %d %s", code, body)
		}
	}

	// PC bersama: endpoint yang sama didaftarkan B berpindah ke B.
	var moved struct {
		ID int64 `json:"id"`
	}
	if code := s.sendJSON(t, b, http.MethodPut, "/api/push/subscriptions", pushBody(endpoint), &moved); code != 200 || moved.ID != saved.ID {
		t.Fatalf("pindah pemilik: %d id %d", code, moved.ID)
	}
	if count(aID) != 0 || count(bID) != 1 {
		t.Fatalf("pemilik sesudah pindah: A %d, B %d", count(aID), count(bID))
	}
	if code := s.call(t, a, http.MethodDelete, fmt.Sprintf("/api/push/subscriptions/%d", saved.ID), ""); code != 404 {
		t.Errorf("hapus perangkat orang lain: %d", code)
	}
	if code := s.call(t, b, http.MethodDelete, fmt.Sprintf("/api/push/subscriptions/%d", saved.ID), ""); code != 204 || count(bID) != 0 {
		t.Errorf("hapus perangkat sendiri: %d", code)
	}

	// Sesi berakhir di semua perangkat: logout dan Cabut semua sesi menghapus semua langganan akun itu.
	for i := range 2 {
		if code := s.call(t, b, http.MethodPut, "/api/push/subscriptions", pushBody(fmt.Sprintf("https://%s/push/b-%d", pushTestHost, i))); code != 200 {
			t.Fatalf("daftar B: %d", code)
		}
	}
	if code := s.call(t, a, http.MethodPut, "/api/push/subscriptions", pushBody("https://"+pushTestHost+"/push/a-1")); code != 200 {
		t.Fatalf("daftar A: %d", code)
	}
	if code := s.call(t, b, http.MethodPost, "/api/auth/logout", ""); code != 204 || count(bID) != 0 || count(aID) != 1 {
		t.Errorf("logout: %d, B %d, A %d", code, count(bID), count(aID))
	}
	if code := s.call(t, manager, http.MethodPost, fmt.Sprintf("/api/users/%d/revoke-sessions", aID), ""); code != 204 || count(aID) != 0 {
		t.Errorf("cabut sesi: %d, A %d", code, count(aID))
	}
}

func TestPushMatiTanpaVAPID(t *testing.T) {
	s := startServer(t)
	testdb.User(t, s.pool, "staf.a", "staff", s.division, true)
	a := s.login(t, "staf.a", testdb.Password)
	// Kunci: 200 tanpa kunci, supaya tidak ada galat console di setiap muat halaman.
	if code, out := s.rawSend(t, a, http.MethodGet, "/api/push/key", ""); code != 200 || strings.TrimSpace(out) != `{"enabled":false}` {
		t.Errorf("GET /api/push/key: %d %s", code, out)
	}
	body := pushBody("https://fcm.googleapis.com/fcm/send/x")
	if code, out := s.rawSend(t, a, http.MethodPut, "/api/push/subscriptions", body); code != 404 || !strings.Contains(out, "Notifikasi perangkat belum diaktifkan di server.") {
		t.Errorf("PUT /api/push/subscriptions: %d %s", code, out)
	}
}

func TestLabelPerangkat(t *testing.T) {
	for ua, want := range map[string]string{
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0": "Edge di Windows",
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36":           "Chrome di Windows",
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0":                                      "Firefox di Windows",
		"Mozilla/5.0 (Macintosh; Intel Mac OS X 14_5) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15":    "Safari di macOS",
		"Go-http-client/1.1": "Browser di perangkat lain",
	} {
		if got := deviceLabel(ua); got != want {
			t.Errorf("%q: %q, mau %q", ua, got, want)
		}
	}
}
