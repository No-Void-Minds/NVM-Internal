package httpapi

import (
	"fmt"
	"math"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"time"

	"github.com/gin-gonic/gin"

	"nvm-internal/internal/access"
	"nvm-internal/internal/auth"
)

const (
	sessionCookie = "nvm_session"
	// Batas panjang mencegah bcrypt dipaksa memproses input raksasa; bcrypt sendiri hanya memakai 72 byte.
	maxUsernameLen = 50
	maxPasswordLen = 72
)

type loginRequest struct {
	Username string `json:"username"`
	Password string `json:"password"`
}

type sessionUser struct {
	ID       int64  `json:"id"`
	Name     string `json:"name"`
	Username string `json:"username"`
	Role     string `json:"role"`
	// Null untuk Direksi, Admin, dan akun layanan (revisi 63).
	DivisionID         *int64  `json:"division_id"`
	DivisionName       string  `json:"division_name,omitempty"`
	JobTitle           *string `json:"job_title"`
	AvatarID           *string `json:"avatar_id"`
	MustChangePassword bool    `json:"must_change_password"`
	// CanCreateTask: Staf dan Manajer boleh membuat task (revisi 27). Dikirim server supaya tombol
	// "Buat task" dan rute /task/baru tidak memakai daftar peran yang ditulis di frontend.
	CanCreateTask bool `json:"can_create_task"`
	// CanEditBrief: boleh mengunggah lampiran brief task (hanya Manajer, FR-TASK-23); form Buat task belum punya
	// can.edit_brief per task.
	CanEditBrief bool `json:"can_edit_brief"`
	// Revisi 60: akun layanan (agen AI cocom) dan id semua akun layanan, untuk label "AI" di nama dan avatar
	// pelaku. Akun layanan berperan Manajer dan juga melewati rute khusus Admin.
	IsService  bool    `json:"is_service"`
	ServiceIDs []int64 `json:"service_ids,omitempty"`
	// Revisi 63 (docs/organisasi.md bagian 4). ModifyAll dan ModifyDivisions: divisi yang datanya boleh diubah, untuk
	// tampilan bawaan dan tanda hanya baca. AssignableRoles: peran yang boleh diberikan di halaman Pengguna.
	ModifyAll       bool     `json:"modify_all"`
	ModifyDivisions []int64  `json:"modify_divisions"`
	AssignableRoles []string `json:"assignable_roles"`
	// TaskRole (revisi 63 O2): peran dasar di task dan Aktivitas: manager (Direksi, Manajer, SPV, akun layanan,
	// memimpin divisinya atau semua divisi bila tanpa divisi), staff, atau admin. Hak per task tetap dari can.*.
	TaskRole string `json:"task_role"`
	// Revisi 68: aturan lihat dari server. Grants: izin lihat divisi lain yang berlaku. SeesAll: hanya Admin manusia
	// sejak revisi 73. CanAskAccess dan CanDecideAccess menentukan isi halaman Akses.
	SeesAll   bool `json:"sees_all"`
	CanSeeHub bool `json:"can_see_hub"`
	// Revisi 73: SeesAllKinds, jenis data yang terlihat untuk semua divisi (Direksi: task, arsip, timeline);
	// CanSeeStatus hanya Admin manusia; CanSeeAktivitas false untuk Direksi. Dipakai menu dan pemilih divisi.
	SeesAllKinds    []access.Kind `json:"sees_all_kinds"`
	CanSeeStatus    bool          `json:"can_see_status"`
	CanSeeAktivitas bool          `json:"can_see_aktivitas"`
	CanAskAccess    bool          `json:"can_ask_access"`
	CanDecideAccess bool          `json:"can_decide_access"`
	// Revisi 74: akses NVM Launcher, aturannya sama dengan /api/auth/verify?app=dashboard. Revisi 77 mengganti namanya
	// dari can_open_dashboard, karena tombol Dashboard kini mengikuti tautan divisi; nilai ini tinggal untuk pengaman
	// ?kembali= ke Launcher.
	CanOpenLauncher bool `json:"can_open_launcher"`
	// Revisi 77: tombol Dashboard untuk semua akun manusia. DashboardURL tautan divisinya (kosong berarti belum
	// diatur); CanEditDashboard menentukan isi pemberitahuan saat tautan kosong.
	ShowDashboard    bool        `json:"show_dashboard"`
	DashboardURL     string      `json:"dashboard_url"`
	CanEditDashboard bool        `json:"can_edit_dashboard"`
	Grants           []grantJSON `json:"grants"`
	// Revisi 78: ViewDivisions, divisi yang terlihat per jenis (divisi sendiri, daftar lihat divisi direksi, divisi
	// direksi lain, izin); kosong untuk yang melihat semua. DireksiSees: daftar lihat divisi direksi pelaku (Panggil,
	// calon PIC). CanManageDireksi: membuat dan mengatur divisi direksi (Admin dan Direksi).
	ViewDivisions    map[access.Kind][]int64 `json:"view_divisions"`
	DireksiSees      []int64                 `json:"direksi_sees"`
	CanManageDireksi bool                    `json:"can_manage_direksi"`
}

type grantJSON struct {
	Kind     access.Kind `json:"kind"`
	Division int64       `json:"division_id"`
	Until    time.Time   `json:"until"`
}

func (s *Server) login(c *gin.Context) {
	var req loginRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Isian login tidak terbaca.")
		return
	}
	req.Username = strings.TrimSpace(req.Username)
	if req.Username == "" || req.Password == "" {
		writeError(c, http.StatusBadRequest, CodeBadRequest, "Username dan password wajib diisi.")
		return
	}
	if len(req.Username) > maxUsernameLen || len(req.Password) > maxPasswordLen {
		writeError(c, http.StatusUnauthorized, CodeInvalidCredentials, msgInvalidCredentials)
		return
	}

	now := s.now()
	res, err := s.auth.Login(c.Request.Context(), req.Username, req.Password, clientAddr(c), now)
	if err != nil {
		s.internalError(c, err)
		return
	}

	switch res.Outcome {
	case auth.LoginInvalid:
		writeError(c, http.StatusUnauthorized, CodeInvalidCredentials, msgInvalidCredentials)
		return
	case auth.LoginLocked:
		minutes := int(math.Ceil(float64(res.RetryAfterSeconds) / 60))
		c.Header("Retry-After", strconv.Itoa(res.RetryAfterSeconds))
		writeError(c, http.StatusLocked, CodeAccountLocked,
			fmt.Sprintf("Akun dikunci sementara karena terlalu banyak percobaan gagal. Coba lagi dalam %d menit.", minutes))
		return
	}

	u := res.User
	if err := s.startSession(c, u.ID, u.Role, u.TokenVersion, u.IsService, now); err != nil {
		s.internalError(c, err)
		return
	}

	c.JSON(http.StatusOK, gin.H{"user": sessionUser{
		ID:                 u.ID,
		Name:               u.Name,
		Username:           u.Username,
		Role:               string(u.Role),
		DivisionID:         int8Ptr(u.DivisionID),
		MustChangePassword: u.MustChangePassword,
	}})
}

func (s *Server) setSessionCookie(c *gin.Context, token string, maxAge int) {
	http.SetCookie(c.Writer, &http.Cookie{
		Name:     sessionCookie,
		Value:    token,
		Path:     "/",
		Domain:   s.cookieDomain,
		MaxAge:   maxAge,
		HttpOnly: true,
		// Lax cukup karena semua perubahan data memakai POST/PUT/DELETE; ditambah cek Origin di langkah 5.
		SameSite: http.SameSiteLaxMode,
		Secure:   s.cookieSecure,
	})
}

func clientAddr(c *gin.Context) *netip.Addr {
	addr, err := netip.ParseAddr(c.ClientIP())
	if err != nil {
		return nil
	}
	addr = addr.Unmap()
	return &addr
}
