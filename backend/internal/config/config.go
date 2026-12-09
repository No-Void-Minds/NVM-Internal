package config

import (
	"errors"
	"fmt"
	"log/slog"
	"os"
	"strconv"
	"strings"

	"github.com/joho/godotenv"
)

type Config struct {
	AppEnv       string
	HTTPAddr     string
	DatabaseURL  string
	JWTSecret    string
	CookieSecure bool
	// CookieDomain kosong berarti cookie hanya untuk host ini (dev). Di produksi diisi domain induk supaya
	// sesi juga terkirim ke subdomain dashboard dan studio yang dijaga forward_auth.
	CookieDomain string
	StorageDir   string
	// TrustedProxies: CIDR yang boleh mengisi X-Forwarded-For dan X-Real-IP. Kosong berarti tidak ada.
	TrustedProxies []string
	// Web Push (revisi 64). Kosong semua berarti push mati; lonceng tetap jalan.
	VAPIDPublicKey  string
	VAPIDPrivateKey Secret
	VAPIDSubject    string
	// PushTestHosts: host:port tambahan untuk layanan push tiruan di uji. Ditolak di produksi.
	PushTestHosts []string
	// RemindersOff: NOTIF_REMINDER=off mematikan pengingat task terbengkalai untuk semua orang (revisi 64 N4).
	RemindersOff bool
}

// Secret menyembunyikan nilainya bila Config tercetak lewat fmt atau slog, supaya kunci privat tidak masuk log.
type Secret string

func (Secret) String() string               { return "[disembunyikan]" }
func (Secret) GoString() string             { return "[disembunyikan]" }
func (Secret) LogValue() slog.Value         { return slog.StringValue("[disembunyikan]") }
func (Secret) MarshalText() ([]byte, error) { return []byte("[disembunyikan]"), nil }
func (s Secret) Reveal() string             { return string(s) }

// Load membaca .env bila ada (dev). Di produksi file itu tidak ada dan nilainya datang dari Docker Compose.
func Load() (Config, error) {
	_ = godotenv.Load()

	c := Config{
		AppEnv:          getenv("APP_ENV", "development"),
		HTTPAddr:        getenv("HTTP_ADDR", ":8080"),
		DatabaseURL:     os.Getenv("DATABASE_URL"),
		JWTSecret:       os.Getenv("JWT_SECRET"),
		StorageDir:      getenv("STORAGE_DIR", "./storage"),
		CookieDomain:    os.Getenv("COOKIE_DOMAIN"),
		TrustedProxies:  splitList(os.Getenv("TRUSTED_PROXIES")),
		VAPIDPublicKey:  os.Getenv("VAPID_PUBLIC_KEY"),
		VAPIDPrivateKey: Secret(os.Getenv("VAPID_PRIVATE_KEY")),
		VAPIDSubject:    os.Getenv("VAPID_SUBJECT"),
		PushTestHosts:   splitList(os.Getenv("PUSH_TEST_HOSTS")),
	}

	secure, err := strconv.ParseBool(getenv("COOKIE_SECURE", "false"))
	if err != nil {
		return Config{}, fmt.Errorf("COOKIE_SECURE harus true atau false: %w", err)
	}
	c.CookieSecure = secure
	// Sistem publik lewat HTTPS (revisi 5): cookie sesi tanpa Secure di produksi bisa terkirim lewat HTTP biasa.
	if c.AppEnv == "production" && !c.CookieSecure {
		return Config{}, errors.New("COOKIE_SECURE wajib true di produksi")
	}

	switch getenv("NOTIF_REMINDER", "on") {
	case "on":
	case "off":
		c.RemindersOff = true
	default:
		return Config{}, errors.New("NOTIF_REMINDER harus on atau off")
	}
	if c.AppEnv == "production" && len(c.PushTestHosts) > 0 {
		return Config{}, errors.New("PUSH_TEST_HOSTS hanya untuk uji dan tidak boleh diisi di produksi")
	}
	// Separuh kunci berarti salah tempel; lebih baik gagal start daripada push diam-diam mati.
	vapid := []bool{c.VAPIDPublicKey != "", c.VAPIDPrivateKey != "", c.VAPIDSubject != ""}
	if (vapid[0] || vapid[1] || vapid[2]) && !(vapid[0] && vapid[1] && vapid[2]) {
		return Config{}, errors.New("VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, dan VAPID_SUBJECT harus diisi bersama atau dikosongkan bersama")
	}

	if c.DatabaseURL == "" {
		return Config{}, errors.New("DATABASE_URL wajib diisi")
	}
	return c, nil
}

func getenv(key, fallback string) string {
	if v, ok := os.LookupEnv(key); ok && v != "" {
		return v
	}
	return fallback
}

// splitList membaca daftar dipisah koma; nilai kosong menghasilkan nil, yang bagi Gin berarti tidak memercayai siapa pun.
func splitList(v string) []string {
	var out []string
	for _, s := range strings.Split(v, ",") {
		if s = strings.TrimSpace(s); s != "" {
			out = append(out, s)
		}
	}
	return out
}
