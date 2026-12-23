package push

import (
	"crypto/ecdh"
	"crypto/rand"
	"encoding/base64"
	"strings"
	"testing"
)

// Revisi 64 N3: endpoint datang dari klien dan server melakukan POST ke sana, jadi hanya layanan push yang dikenal
// yang diterima (SSRF).
func TestValidEndpoint(t *testing.T) {
	test := []string{"127.0.0.1:9443"}
	cases := []struct {
		url string
		ok  bool
	}{
		{"https://fcm.googleapis.com/fcm/send/abc", true},
		{"https://wns2-sg2p.notify.windows.com/w/?token=abc", true},
		{"https://updates.push.services.mozilla.com/wpush/v2/abc", true},
		{"https://web.push.apple.com/abc", true},
		{"https://127.0.0.1:9443/push/abc", true},
		{"http://fcm.googleapis.com/fcm/send/abc", false},
		{"https://fcm.googleapis.com:8443/fcm/send/abc", false},
		{"https://user:pw@fcm.googleapis.com/abc", false},
		{"https://evilfcm.googleapis.com.example.com/abc", false},
		{"https://notify.windows.com.evil.test/abc", false},
		{"https://xnotify.windows.com/abc", false},
		{"https://127.0.0.1/push/abc", false},
		{"https://127.0.0.1:9444/push/abc", false},
		{"https://169.254.169.254/latest/meta-data", false},
		{"https://localhost/abc", false},
		{"fcm.googleapis.com/abc", false},
		{"https://fcm.googleapis.com/" + strings.Repeat("a", 1000), false},
	}
	for _, c := range cases {
		if err := ValidEndpoint(c.url, test); (err == nil) != c.ok {
			t.Errorf("%q: err %v, harapan lolos %v", c.url, err, c.ok)
		}
	}
	if ValidEndpoint("https://127.0.0.1:9443/push/abc", nil) == nil {
		t.Error("host uji diterima tanpa PUSH_TEST_HOSTS")
	}
}

func TestValidKeys(t *testing.T) {
	k, _ := ecdh.P256().GenerateKey(rand.Reader)
	p256dh := base64.RawURLEncoding.EncodeToString(k.PublicKey().Bytes())
	auth := base64.RawURLEncoding.EncodeToString(make([]byte, 16))
	if err := ValidKeys(p256dh, auth); err != nil {
		t.Fatalf("kunci sah ditolak: %v", err)
	}
	if ValidKeys(p256dh+"==", auth+"==") != nil {
		t.Error("kunci berpadding ditolak")
	}
	bad := append([]byte{4}, make([]byte, 64)...)
	for _, c := range [][2]string{
		{base64.RawURLEncoding.EncodeToString(bad), auth},
		{p256dh, base64.RawURLEncoding.EncodeToString(make([]byte, 15))},
		{"bukan base64!", auth},
		{"", ""},
	} {
		if ValidKeys(c[0], c[1]) == nil {
			t.Errorf("kunci tidak sah diterima: %q %q", c[0], c[1])
		}
	}
}

func TestMessageTanpaRincian(t *testing.T) {
	m := message(7, "request_delete", "T-0012", strings.Repeat("é", 90))
	if want := "T-0012 " + strings.Repeat("é", 79) + "…"; m.Title != want {
		t.Errorf("judul %q", m.Title)
	}
	if m.Body != "Minta dihapus" || m.URL != "/task/T-0012" || m.Tag != "notif-7" || m.ID != 7 {
		t.Errorf("pesan %+v", m)
	}
	for kind := range kindText {
		if message(1, kind, "T-1", "x").Body == "" {
			t.Errorf("jenis %s tanpa teks", kind)
		}
	}
}

// Revisi 81: push sebutan tanpa nama penyebut dan tanpa isi komentar.
func TestMentionMessage(t *testing.T) {
	m := mentionMessage(9, "Rencana Q1", "b1", "c1", "m1")
	if m.Title != "Disebut di komentar" || m.Body != "Kamu disebut di komentar papan Rencana Q1" ||
		m.URL != "/whiteboard/b1?kartu=c1&komentar=m1" || m.Tag != "notif-9" {
		t.Errorf("pesan %+v", m)
	}
}
