package main

import (
	"bytes"
	"encoding/base64"
	"strings"
	"testing"
)

// Revisi 64 N3: `server vapid` menulis dua baris env yang bisa langsung ditambahkan ke deploy/.env.
func TestVapidMenulisBarisEnv(t *testing.T) {
	var out, errOut bytes.Buffer
	if code := runVapid(&out, &errOut); code != 0 {
		t.Fatalf("kode %d: %s", code, errOut.String())
	}
	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	if len(lines) != 2 || !strings.HasPrefix(lines[0], "VAPID_PUBLIC_KEY=") || !strings.HasPrefix(lines[1], "VAPID_PRIVATE_KEY=") {
		t.Fatalf("keluaran: %d baris", len(lines))
	}
	pub, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(strings.TrimPrefix(lines[0], "VAPID_PUBLIC_KEY="), "="))
	if err != nil || len(pub) != 65 {
		t.Errorf("kunci publik tidak sah: %d byte, %v", len(pub), err)
	}
	// Pesan ke stderr (yang tampil di layar) tidak boleh memuat kunci.
	if strings.Contains(errOut.String(), strings.TrimPrefix(lines[1], "VAPID_PRIVATE_KEY=")) {
		t.Error("kunci privat tampil di stderr")
	}
}
