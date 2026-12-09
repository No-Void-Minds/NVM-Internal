package config

import (
	"bytes"
	"fmt"
	"log/slog"
	"strings"
	"testing"
)

const testPrivate = "KUNCI-PRIVAT-UJI-0123456789"

func setVAPID(t *testing.T, env, testHosts string) {
	t.Setenv("DATABASE_URL", "postgres://x@localhost/x")
	t.Setenv("APP_ENV", env)
	t.Setenv("COOKIE_SECURE", "true")
	t.Setenv("VAPID_PUBLIC_KEY", "kunci-publik")
	t.Setenv("VAPID_PRIVATE_KEY", testPrivate)
	t.Setenv("VAPID_SUBJECT", "mailto:admin@example.test")
	t.Setenv("PUSH_TEST_HOSTS", testHosts)
}

// Revisi 64 N3: kunci privat VAPID tidak boleh tercetak walaupun Config dicetak utuh ke log.
func TestKunciVAPIDTidakTercetak(t *testing.T) {
	setVAPID(t, "development", "")
	c, err := Load()
	if err != nil {
		t.Fatal(err)
	}
	if c.VAPIDPrivateKey.Reveal() != testPrivate {
		t.Fatal("kunci privat tidak terbaca")
	}
	var logs bytes.Buffer
	slog.New(slog.NewTextHandler(&logs, nil)).Info("config", "cfg", c, "kunci", c.VAPIDPrivateKey)
	slog.New(slog.NewJSONHandler(&logs, nil)).Info("config", "cfg", c, "kunci", c.VAPIDPrivateKey)
	for _, out := range []string{fmt.Sprint(c), fmt.Sprintf("%+v", c), fmt.Sprintf("%#v", c), logs.String()} {
		if strings.Contains(out, testPrivate) {
			t.Errorf("kunci privat tercetak: %s", out)
		}
	}
}

func TestPushTestHostsDitolakDiProduksi(t *testing.T) {
	setVAPID(t, "production", "127.0.0.1:9443")
	if _, err := Load(); err == nil || !strings.Contains(err.Error(), "PUSH_TEST_HOSTS") {
		t.Fatalf("galat: %v", err)
	}
	t.Setenv("APP_ENV", "development")
	if c, err := Load(); err != nil || len(c.PushTestHosts) != 1 {
		t.Fatalf("dev: %v %v", err, c.PushTestHosts)
	}
}

func TestVAPIDHarusLengkap(t *testing.T) {
	setVAPID(t, "development", "")
	t.Setenv("VAPID_SUBJECT", "")
	if _, err := Load(); err == nil {
		t.Fatal("VAPID tanpa subjek diterima")
	}
	t.Setenv("VAPID_PUBLIC_KEY", "")
	t.Setenv("VAPID_PRIVATE_KEY", "")
	if _, err := Load(); err != nil {
		t.Fatalf("VAPID kosong semua ditolak: %v", err)
	}
}

func TestNotifReminder(t *testing.T) {
	setVAPID(t, "development", "")
	for v, off := range map[string]bool{"": false, "on": false, "off": true} {
		t.Setenv("NOTIF_REMINDER", v)
		c, err := Load()
		if err != nil || c.RemindersOff != off {
			t.Errorf("%q: off %v, err %v", v, c.RemindersOff, err)
		}
	}
	t.Setenv("NOTIF_REMINDER", "mati")
	if _, err := Load(); err == nil {
		t.Error("nilai tidak dikenal diterima")
	}
}
