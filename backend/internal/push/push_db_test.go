package push

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/ecdh"
	"crypto/hkdf"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"nvm-internal/internal/testdb"
)

type captured struct {
	header http.Header
	body   []byte
}

// decrypt membuka isi aes128gcm (RFC 8188 dan 8291) dengan kunci langganan uji, seperti yang dilakukan browser.
func decrypt(t *testing.T, ua *ecdh.PrivateKey, auth, body []byte) []byte {
	t.Helper()
	salt, rs, idlen := body[:16], binary.BigEndian.Uint32(body[16:20]), int(body[20])
	asPub := body[21 : 21+idlen]
	ct := body[21+idlen:]
	if int(rs) < len(ct) {
		t.Fatalf("lebih dari satu record: rs %d, isi %d", rs, len(ct))
	}
	pub, err := ecdh.P256().NewPublicKey(asPub)
	if err != nil {
		t.Fatal(err)
	}
	shared, err := ua.ECDH(pub)
	if err != nil {
		t.Fatal(err)
	}
	info := append(append([]byte("WebPush: info\x00"), ua.PublicKey().Bytes()...), asPub...)
	ikm, _ := hkdf.Key(sha256.New, shared, auth, string(info), 32)
	cek, _ := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: aes128gcm\x00", 16)
	nonce, _ := hkdf.Key(sha256.New, ikm, salt, "Content-Encoding: nonce\x00", 12)
	block, _ := aes.NewCipher(cek)
	gcm, _ := cipher.NewGCM(block)
	plain, err := gcm.Open(nil, nonce, ct, nil)
	if err != nil {
		t.Fatalf("isi tidak bisa didekripsi: %v", err)
	}
	plain = bytes.TrimRight(plain, "\x00")
	if len(plain) == 0 || plain[len(plain)-1] != 2 {
		t.Fatal("penanda akhir record tidak ada")
	}
	return plain[:len(plain)-1]
}

type syncBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (s *syncBuffer) Write(p []byte) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.b.Write(p)
}
func (s *syncBuffer) String() string { s.mu.Lock(); defer s.mu.Unlock(); return s.b.String() }

// Revisi 64 N3: push ke layanan tiruan. Isi terenkripsi bisa dibuka dengan kunci langganan, header TTL, Urgency, dan
// VAPID ada, isi tanpa deskripsi dan alasan, 410 menghapus langganan, 500 tidak, jenis yang dimatikan tidak dikirim,
// dan log tidak memuat path endpoint.
func TestKirimPush(t *testing.T) {
	ctx := context.Background()
	pool := testdb.Pool(t)
	div := testdb.Division(t, pool, "Marketing", true)
	maker := testdb.User(t, pool, "manajer.a", "manager", div, true)
	u := testdb.User(t, pool, "staf.a", "staff", div, true)
	title := strings.Repeat("Judul panjang ", 8)
	var taskID string
	if err := pool.QueryRow(ctx, `INSERT INTO tasks (title, description, urgency, division_id, requested_by)
		VALUES ($1, 'DESKRIPSI-RAHASIA', 'low', $2, $3) RETURNING id`, title, div, maker).Scan(&taskID); err != nil {
		t.Fatal(err)
	}
	var reqID, notifID int64
	if err := pool.QueryRow(ctx, `INSERT INTO task_requests (task_id, kind, requested_by, reason)
		VALUES ($1, 'check', $2, 'ALASAN-RAHASIA') RETURNING id`, taskID, maker).Scan(&reqID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO notifications (user_id, kind, task_id, request_id, actor_id)
		VALUES ($1, 'request_check', $2, $3, $4) RETURNING id`, u, taskID, reqID, maker).Scan(&notifID); err != nil {
		t.Fatal(err)
	}

	var status atomic.Int32
	status.Store(201)
	got := make(chan captured, 4)
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		got <- captured{r.Header.Clone(), b}
		w.WriteHeader(int(status.Load()))
	}))
	defer srv.Close()
	host := strings.TrimPrefix(srv.URL, "https://")

	ua, _ := ecdh.P256().GenerateKey(rand.Reader)
	auth := make([]byte, 16)
	_, _ = rand.Read(auth)
	enc := base64.RawURLEncoding.EncodeToString
	subscribe := func() {
		t.Helper()
		if _, err := pool.Exec(ctx, `INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, device_label)
			VALUES ($1, $2, $3, $4, 'Edge di Windows') ON CONFLICT (endpoint) DO NOTHING`,
			u, srv.URL+"/push/rahasia-abc", enc(ua.PublicKey().Bytes()), enc(auth)); err != nil {
			t.Fatal(err)
		}
	}
	subs := func() int {
		var n int
		_ = pool.QueryRow(ctx, `SELECT count(*) FROM push_subscriptions`).Scan(&n)
		return n
	}
	subscribe()

	private, public, err := GenerateKeys()
	if err != nil {
		t.Fatal(err)
	}
	logs := &syncBuffer{}
	s := NewSender(pool, slog.New(slog.NewTextHandler(logs, nil)), Config{
		PublicKey: public, PrivateKey: private, Subject: "mailto:admin@example.test", TestHosts: []string{host},
	})
	runCtx, cancel := context.WithCancel(ctx)
	defer cancel()
	s.Run(runCtx, 2)
	s.Enqueue(notifID)
	s.Wait()

	var c captured
	select {
	case c = <-got:
	case <-time.After(5 * time.Second):
		t.Fatal("layanan tiruan tidak menerima push")
	}
	if c.header.Get("TTL") != "86400" || c.header.Get("Urgency") != "high" || c.header.Get("Content-Encoding") != "aes128gcm" {
		t.Errorf("header: %v", c.header)
	}
	authz := c.header.Get("Authorization")
	if !strings.HasPrefix(authz, "vapid t=") || !strings.Contains(authz, ", k="+public) {
		t.Fatalf("Authorization: %q", authz)
	}
	jwt := strings.Split(strings.TrimPrefix(strings.Split(authz, ",")[0], "vapid t="), ".")
	claims, _ := base64.RawURLEncoding.DecodeString(jwt[1])
	var cl struct{ Aud, Sub string }
	_ = json.Unmarshal(claims, &cl)
	if cl.Sub != "mailto:admin@example.test" || cl.Aud != srv.URL {
		t.Errorf("klaim VAPID: %s", claims)
	}
	plain := decrypt(t, ua, auth, c.body)
	var m Message
	if err := json.Unmarshal(plain, &m); err != nil {
		t.Fatalf("isi bukan JSON: %q", plain)
	}
	if m.Body != "Minta dicek" || m.URL != "/task/"+taskID || m.ID != notifID || !strings.HasPrefix(m.Title, taskID+" Judul") {
		t.Errorf("isi push: %+v", m)
	}
	if strings.Contains(string(plain), "RAHASIA") || strings.Contains(string(plain), "manajer") {
		t.Errorf("isi push memuat rincian: %s", plain)
	}

	status.Store(500)
	s.Send(ctx, notifID)
	<-got
	if subs() != 1 {
		t.Error("500 menghapus langganan")
	}
	if l := logs.String(); strings.Contains(l, "rahasia-abc") || !strings.Contains(l, host) || !strings.Contains(l, "status=500") {
		t.Errorf("log: %s", l)
	}

	status.Store(410)
	s.Send(ctx, notifID)
	<-got
	if subs() != 0 {
		t.Error("410 tidak menghapus langganan")
	}

	status.Store(404)
	subscribe()
	s.Send(ctx, notifID)
	<-got
	if subs() != 0 {
		t.Error("404 tidak menghapus langganan")
	}

	// Jenis yang dimatikan di Profil (N4) tidak dikirim; notifikasi yang sudah dibaca juga tidak.
	status.Store(201)
	subscribe()
	if _, err := pool.Exec(ctx, `INSERT INTO notification_settings (user_id, push_muted_kinds) VALUES ($1, '{request_check}')`, u); err != nil {
		t.Fatal(err)
	}
	s.Send(ctx, notifID)
	if _, err := pool.Exec(ctx, `UPDATE notification_settings SET push_muted_kinds = '{}'; UPDATE notifications SET read_at = now()`); err != nil {
		t.Fatal(err)
	}
	s.Send(ctx, notifID)
	select {
	case <-got:
		t.Error("push terkirim untuk jenis yang dimatikan atau notifikasi yang sudah dibaca")
	case <-time.After(300 * time.Millisecond):
	}

	// Galat jaringan: url.Error memuat URL lengkap, tetapi log hanya boleh memuat penyebabnya.
	srv.Close()
	if _, err := pool.Exec(ctx, `UPDATE notifications SET read_at = NULL`); err != nil {
		t.Fatal(err)
	}
	s.Send(ctx, notifID)
	if l := logs.String(); strings.Contains(l, "rahasia-abc") || !strings.Contains(l, "push gagal") {
		t.Errorf("log galat jaringan: %s", l)
	}

	// Baris lama dengan host di luar daftar dihapus saat kirim, tanpa POST.
	if _, err := pool.Exec(ctx, `UPDATE push_subscriptions SET endpoint = 'https://evil.example.test/x'`); err != nil {
		t.Fatal(err)
	}
	s.Send(ctx, notifID)
	if subs() != 0 {
		t.Error("endpoint di luar daftar tidak dihapus")
	}
}

func TestPengirimNilBilaVAPIDKosong(t *testing.T) {
	var s *Sender = NewSender(nil, nil, Config{})
	if s != nil {
		t.Fatal("pengirim dibuat tanpa kunci")
	}
	s.Enqueue(1)
	s.Run(context.Background(), 1)
	if s.PublicKey() != "" || s.TestHosts() != nil {
		t.Error("nilai dari pengirim nil")
	}
}
