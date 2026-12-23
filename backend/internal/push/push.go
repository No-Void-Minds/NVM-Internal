// Package push mengirim Web Push ke perangkat yang berlangganan (revisi 64, docs/notifikasi.md bagian 5). Lonceng
// tetap sumber kebenaran: push yang gagal atau terbuang tidak menghilangkan notifikasi dari aplikasi.
package push

import (
	"context"
	"crypto/ecdh"
	"crypto/tls"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	webpush "github.com/SherClockHolmes/webpush-go"
	"github.com/jackc/pgx/v5/pgxpool"

	"nvm-internal/internal/db/sqlc"
)

// Config: kunci VAPID dan host uji. Kosong berarti push mati.
type Config struct {
	PublicKey  string
	PrivateKey string
	Subject    string
	TestHosts  []string
}

// Layanan push browser yang diterima. Endpoint datang dari klien dan server melakukan POST ke sana, jadi tanpa
// daftar tetap ini menjadi celah SSRF. Awalan titik berarti subdomain apa pun.
var allowedHosts = []string{
	"fcm.googleapis.com",                // Chrome dan peramban Chromium lain
	".notify.windows.com",               // Edge
	"updates.push.services.mozilla.com", // Firefox
	".push.apple.com",                   // Safari
}

var (
	ErrEndpoint = errors.New("Layanan notifikasi browser ini tidak dikenal.")
	ErrKeys     = errors.New("Kunci langganan dari browser tidak valid. Coba aktifkan ulang.")
)

// ValidEndpoint menerima https ke layanan push yang dikenal, atau host:port uji dari PUSH_TEST_HOSTS.
func ValidEndpoint(raw string, testHosts []string) error {
	if len(raw) > 1000 {
		return ErrEndpoint
	}
	u, err := url.Parse(raw)
	if err != nil || u.Scheme != "https" || u.User != nil || u.Host == "" || u.Fragment != "" {
		return ErrEndpoint
	}
	for _, h := range testHosts {
		if strings.EqualFold(u.Host, h) {
			return nil
		}
	}
	if u.Port() != "" {
		return ErrEndpoint
	}
	host := strings.ToLower(u.Hostname())
	for _, h := range allowedHosts {
		if host == h || (strings.HasPrefix(h, ".") && strings.HasSuffix(host, h)) {
			return nil
		}
	}
	return ErrEndpoint
}

// ValidKeys memeriksa kunci dari PushSubscription: p256dh titik P-256 yang sah, auth 16 byte.
func ValidKeys(p256dh, auth string) error {
	pk, err1 := decodeKey(p256dh)
	a, err2 := decodeKey(auth)
	if err1 != nil || err2 != nil || len(a) != 16 {
		return ErrKeys
	}
	if _, err := ecdh.P256().NewPublicKey(pk); err != nil {
		return ErrKeys
	}
	return nil
}

func decodeKey(s string) ([]byte, error) {
	return base64.RawURLEncoding.DecodeString(strings.TrimRight(s, "="))
}

// GenerateKeys membuat pasangan kunci VAPID baru (subperintah `server vapid`).
func GenerateKeys() (private, public string, err error) {
	return webpush.GenerateVAPIDKeys()
}

// Sender mengirim push sesudah commit, lewat antrean berkapasitas tetap dan beberapa worker.
type Sender struct {
	pool      *pgxpool.Pool
	log       *slog.Logger
	cfg       Config
	client    *http.Client
	queue     chan int64
	testHosts []string
	// wg hanya dipakai test untuk menunggu antrean kosong.
	wg sync.WaitGroup
}

// queueSize: notifikasi yang menunggu dikirim. Lebih dari ini dibuang dan dicatat; lonceng tetap memuatnya.
const queueSize = 512

// NewSender mengembalikan nil bila VAPID belum dipasang; semua metode aman dipanggil pada nil.
func NewSender(pool *pgxpool.Pool, log *slog.Logger, cfg Config) *Sender {
	if cfg.PublicKey == "" || cfg.PrivateKey == "" {
		return nil
	}
	transport := http.DefaultTransport.(*http.Transport).Clone()
	if len(cfg.TestHosts) > 0 {
		// Layanan tiruan di uji memakai sertifikat buatan sendiri. Config menolak PUSH_TEST_HOSTS di produksi.
		transport.TLSClientConfig = &tls.Config{InsecureSkipVerify: true} //nolint:gosec
	}
	return &Sender{
		pool: pool, log: log, cfg: cfg, testHosts: cfg.TestHosts,
		queue: make(chan int64, queueSize),
		client: &http.Client{
			Timeout:   15 * time.Second,
			Transport: transport,
			// Redirect dari layanan push bisa mengarah ke host mana pun, jadi tidak diikuti (SSRF).
			CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
		},
	}
}

func (s *Sender) PublicKey() string {
	if s == nil {
		return ""
	}
	return s.cfg.PublicKey
}

func (s *Sender) TestHosts() []string {
	if s == nil {
		return nil
	}
	return s.testHosts
}

// Enqueue tidak pernah menahan pemanggil (pendengar pg_notify).
func (s *Sender) Enqueue(notificationID int64) {
	if s == nil {
		return
	}
	s.wg.Add(1)
	select {
	case s.queue <- notificationID:
	default:
		s.wg.Done()
		s.log.Warn("antrean push penuh, push dibuang", "notifikasi", notificationID)
	}
}

// Run menjalankan worker sampai ctx selesai. Push yang masih di antrean saat itu hilang (lonceng tetap memuatnya).
func (s *Sender) Run(ctx context.Context, workers int) {
	if s == nil {
		return
	}
	for range workers {
		go func() {
			for {
				select {
				case <-ctx.Done():
					return
				case id := <-s.queue:
					s.Send(ctx, id)
					s.wg.Done()
				}
			}
		}()
	}
}

// Message: isi push yang dibaca sw.js. Tanpa deskripsi, alasan, atau nama pelaku (jawaban N0 nomor 4).
type Message struct {
	Title string `json:"title"`
	Body  string `json:"body"`
	URL   string `json:"url"`
	Tag   string `json:"tag"`
	ID    int64  `json:"id"`
	// Kind hanya diisi untuk panggilan (revisi 70): sw.js menahannya di layar dan meneruskannya ke tab yang terlihat.
	Kind string `json:"kind,omitempty"`
}

var kindText = map[string]string{
	"pic_task":         "Kamu jadi PIC task ini",
	"pic_subtask":      "Kamu jadi PIC sub task",
	"task_ready":       "Masuk Ready, menunggu persetujuan",
	"task_revision":    "Dikembalikan untuk revisi",
	"task_completed":   "Task Completed",
	"request_check":    "Minta dicek",
	"request_delete":   "Minta dihapus",
	"request_rejected": "Permintaanmu ditolak",
	"request_done":     "Permintaanmu sudah ditindaklanjuti",
	"reminder_stale":   "Task ini belum berubah beberapa hari",
	"borrow_approved":  "PIC dari divisi lain disetujui",
	"borrow_rejected":  "PIC dari divisi lain ditolak",
}

func message(id int64, kind, taskID, title string) Message {
	if utf8.RuneCountInString(title) > 80 {
		title = string([]rune(title)[:79]) + "…"
	}
	return Message{Title: taskID + " " + title, Body: kindText[kind], URL: "/task/" + taskID, Tag: "notif-" + strconv.FormatInt(id, 10), ID: id}
}

var accessKindName = map[string]string{
	"task": "Task", "arsip": "Arsip", "aktivitas": "Aktivitas", "timeline": "Timeline", "whiteboard": "Whiteboard",
}

var shortMonth = [...]string{"Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"}

var wib = time.FixedZone("WIB", 7*3600)

// accessMessage: push izin lihat (revisi 68), tanpa nama peminta atau penyetuju (e2). until disimpan sebagai awal
// hari sesudah tanggal terakhir, jadi tanggal yang ditampilkan mundur satu detik.
func accessMessage(id int64, kind, accessKind, division string, until time.Time) Message {
	d := until.Add(-time.Second).In(wib)
	date := fmt.Sprintf("%d %s", d.Day(), shortMonth[d.Month()-1])
	what := accessKindName[accessKind]
	m := Message{URL: "/akses", Tag: "notif-" + strconv.FormatInt(id, 10), ID: id}
	switch kind {
	case "access_request":
		m.Title, m.Body = "Permintaan akses", "Permintaan lihat "+what+" timmu sampai "+date
	case "access_approved":
		m.Title, m.Body = "Akses disetujui", "Kamu bisa melihat "+what+" "+division+" sampai "+date
	case "access_rejected":
		m.Title, m.Body = "Permintaan akses ditolak", "Permintaan lihat "+what+" "+division+" ditolak"
	case "access_revoked":
		m.Title, m.Body = "Akses dicabut", "Akses lihat "+what+" "+division+" dicabut"
	}
	return m
}

// callMessage: satu-satunya push yang memuat nama pelaku (revisi 69, keputusan di docs/notifikasi.md bagian 13):
// panggilan tidak berguna tanpa tahu siapa yang memanggil.
func callMessage(id int64, caller, msg string) Message {
	if msg == "" {
		msg = "Tanpa pesan." // sama dengan lonceng; teks ini juga tampil di toast dalam aplikasi (revisi 70)
	}
	return Message{Title: "Kamu dipanggil " + caller, Body: msg, URL: "/", Tag: "notif-" + strconv.FormatInt(id, 10), ID: id, Kind: "panggilan"}
}

// mentionMessage: sebutan di komentar Whiteboard (revisi 81), tanpa nama penyebut dan tanpa isi komentar seperti
// push lain (revisi 64). Judul papan sudah terlihat oleh penerima karena sebutan hanya boleh untuk yang melihatnya.
func mentionMessage(id int64, board, boardID, cardID, commentID string) Message {
	if utf8.RuneCountInString(board) > 80 {
		board = string([]rune(board)[:79]) + "…"
	}
	return Message{Title: "Disebut di komentar", Body: "Kamu disebut di komentar papan " + board,
		URL: "/whiteboard/" + boardID + "?kartu=" + cardID + "&komentar=" + commentID, Tag: "notif-" + strconv.FormatInt(id, 10), ID: id}
}

// Send mengirim satu notifikasi ke semua perangkat penerimanya. Galat hanya dicatat: tidak ada ulang kirim.
func (s *Sender) Send(ctx context.Context, notificationID int64) {
	q := sqlc.New(s.pool)
	targets, err := q.PushTargets(ctx, notificationID)
	if err != nil {
		s.log.Warn("baca tujuan push", "err", err)
		return
	}
	for _, t := range targets {
		host := hostOf(t.Endpoint)
		// Diperiksa lagi saat kirim: baris lama atau daftar host yang berubah tidak boleh membuka jalan SSRF.
		if ValidEndpoint(t.Endpoint, s.testHosts) != nil {
			s.log.Warn("endpoint push di luar daftar, langganan dihapus", "host", host)
			_ = q.DeletePushSubscription(ctx, t.ID)
			continue
		}
		m := message(notificationID, t.Kind, t.TaskID.String, t.TaskTitle)
		switch {
		case strings.HasPrefix(t.Kind, "access_"):
			m = accessMessage(notificationID, t.Kind, t.AccessKind.String, t.AccessDivision.String, t.AccessUntil.Time)
		case t.Kind == "borrow_request":
			// Revisi 68 P4, tanpa nama (e2): penyetuju membuka halaman Akses untuk memutus.
			m.Title, m.Body, m.URL = "Permintaan PIC", "Anggota timmu diminta tim "+t.TaskDivision.String+" untuk "+t.TaskID.String, "/akses"
		case t.Kind == "panggilan":
			m = callMessage(notificationID, t.CallerName, t.CallMessage)
		case t.Kind == "wb_mention":
			m = mentionMessage(notificationID, t.WbBoardTitle, t.WbBoardID.String(), t.WbCardID.String(), t.WbCommentID.String())
		}
		body, _ := json.Marshal(m)
		urgency := webpush.UrgencyNormal
		if t.Kind == "request_check" || t.Kind == "request_delete" || t.Kind == "panggilan" {
			urgency = webpush.UrgencyHigh
		}
		resp, err := webpush.SendNotificationWithContext(ctx, body, &webpush.Subscription{
			Endpoint: t.Endpoint, Keys: webpush.Keys{P256dh: t.P256dh, Auth: t.Auth},
		}, &webpush.Options{
			HTTPClient:      s.client,
			Subscriber:      strings.TrimPrefix(s.cfg.Subject, "mailto:"),
			TTL:             86400,
			Urgency:         urgency,
			VAPIDPublicKey:  s.cfg.PublicKey,
			VAPIDPrivateKey: s.cfg.PrivateKey,
		})
		if err != nil {
			// url.Error memuat URL lengkap, dan path endpoint adalah rahasia langganan; hanya penyebabnya dicatat.
			var ue *url.Error
			if errors.As(err, &ue) {
				err = ue.Err
			}
			s.log.Warn("push gagal", "host", host, "err", err)
			continue
		}
		resp.Body.Close()
		switch {
		case resp.StatusCode >= 200 && resp.StatusCode < 300:
		case resp.StatusCode == http.StatusNotFound || resp.StatusCode == http.StatusGone:
			if err := q.DeletePushSubscription(ctx, t.ID); err != nil {
				s.log.Warn("hapus langganan push kedaluwarsa", "err", err)
			}
		default:
			s.log.Warn("push ditolak layanan", "host", host, "status", resp.StatusCode)
		}
	}
}

func hostOf(endpoint string) string {
	if u, err := url.Parse(endpoint); err == nil {
		return u.Host
	}
	return "?"
}

// Wait menunggu antrean kosong; hanya untuk test.
func (s *Sender) Wait() { s.wg.Wait() }
