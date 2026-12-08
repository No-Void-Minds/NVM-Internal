// Package account berisi pengelolaan akun oleh Admin dan Manajer (FR-AUTH-04).
package account

import (
	"context"
	"errors"

	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgxpool"

	"nvm-internal/internal/audit"
	"nvm-internal/internal/auth"
	"nvm-internal/internal/db/sqlc"
)

var (
	ErrNotFound       = errors.New("akun tidak ditemukan")
	ErrUsernameTaken  = errors.New("username sudah dipakai")
	ErrSelfDeactivate = errors.New("tidak bisa menonaktifkan akun sendiri")
	ErrLastManager    = errors.New("harus ada minimal satu Admin atau Manajer aktif")
	// Revisi 60: akun layanan tidak boleh menyentuh akun Admin manusia, karena Admin manusia pemegang tombol
	// pencabutan akun layanan; juga tidak boleh membuat atau menjadikan akun Admin.
	ErrServiceVsAdmin = errors.New("akun layanan tidak boleh mengubah akun Admin")
	ErrServiceSelf    = errors.New("akun layanan tidak boleh mengubah peran atau penanda dirinya")
	ErrServiceSelfSet = errors.New("tidak bisa mengubah penanda layanan akun sendiri")
)

// guardService menolak aksi akun layanan terhadap akun Admin manusia (revisi 60). Dipanggil sesudah baris sasaran
// dikunci, jadi peran yang diperiksa adalah peran saat ini.
func guardService(actor Actor, u sqlc.GetUserForUpdateRow) error {
	if actor.Service && u.Role == sqlc.UserRoleAdmin && !u.IsService {
		return ErrServiceVsAdmin
	}
	return nil
}

// ValidationError membawa pesan yang aman ditampilkan langsung ke pengguna. Field diisi bila galatnya milik
// satu kolom form, supaya frontend bisa menaruh pesan di bawah kolom itu.
type ValidationError struct {
	Message string
	Field   string
}

func (e *ValidationError) Error() string { return e.Message }

func invalid(msg string) error { return &ValidationError{Message: msg} }

func invalidField(field, msg string) error { return &ValidationError{Message: msg, Field: field} }

func withField(err error, field string) error {
	var ve *ValidationError
	if errors.As(err, &ve) {
		return invalidField(field, ve.Message)
	}
	return err
}

const (
	// 6 sejak revisi 8, atas permintaan Manajer, untuk akun baru dan password sementara dari reset.
	// Pengamannya ada di tempat lain: kuncian akun setelah gagal berulang dan batas percobaan login per IP.
	minPasswordLen = 6
	maxPasswordLen = 72
)

var usernamePattern = regexp.MustCompile(`^[A-Za-z0-9._-]{3,50}$`)

// Actor adalah pengelola yang melakukan aksi, dicatat sebagai pelaku di audit log.
// Actor adalah pengelola yang melakukan aksi, dicatat sebagai pelaku di audit log.
type Actor = audit.Actor

type CreateInput struct {
	Name       string
	Username   string
	Role       sqlc.UserRole
	DivisionID int64
	Password   string
	Access     Access
}

type UpdateInput struct {
	Name       string
	Role       sqlc.UserRole
	DivisionID int64
	Access     AccessPatch
}

// AccessPatch: nil berarti akses itu tidak diubah.
type AccessPatch struct {
	ManageTimeline, ManageNotes *bool
}

func (p AccessPatch) apply(a Access) Access {
	if p.ManageTimeline != nil {
		a.ManageTimeline = *p.ManageTimeline
	}
	if p.ManageNotes != nil {
		a.ManageNotes = *p.ManageNotes
	}
	return a
}

// Access adalah akses tambahan per pengguna (revisi 38). Hanya disimpan untuk Staf: Manajer selalu punya
// keduanya dan Admin hanya membaca, jadi untuk dua peran itu nilainya dikosongkan (CHECK users_access_staff_only).
type Access struct {
	ManageTimeline bool `json:"can_manage_timeline"`
	ManageNotes    bool `json:"can_manage_notes"`
}

func (a Access) forRole(role sqlc.UserRole) Access {
	if role != sqlc.UserRoleStaff {
		return Access{}
	}
	return a
}

func (a Access) audit() map[string]any {
	return map[string]any{
		"can_manage_timeline": a.ManageTimeline, "can_manage_notes": a.ManageNotes,
	}
}

type Service struct {
	pool *pgxpool.Pool
}

func NewService(pool *pgxpool.Pool) *Service {
	return &Service{pool: pool}
}

func (s *Service) List(ctx context.Context) ([]sqlc.ListUsersRow, error) {
	return sqlc.New(s.pool).ListUsers(ctx)
}

func (s *Service) Create(ctx context.Context, actor Actor, in CreateInput) (int64, error) {
	in.Name = strings.TrimSpace(in.Name)
	in.Username = strings.TrimSpace(in.Username)
	if err := validateName(in.Name); err != nil {
		return 0, err
	}
	if !usernamePattern.MatchString(in.Username) {
		return 0, invalid("Username 3 sampai 50 karakter: huruf, angka, titik, garis bawah, atau tanda hubung, tanpa spasi.")
	}
	if !validRole(in.Role) {
		return 0, invalid("Peran tidak dikenal.")
	}
	if actor.Service && in.Role == sqlc.UserRoleAdmin {
		return 0, ErrServiceVsAdmin
	}
	if err := validatePassword(in.Password); err != nil {
		return 0, err
	}
	hash, err := auth.HashPassword(in.Password)
	if err != nil {
		return 0, err
	}

	access := in.Access.forRole(in.Role)
	var id int64
	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		if err := requireActiveDivision(ctx, q, in.DivisionID); err != nil {
			return err
		}
		id, err = q.CreateUser(ctx, sqlc.CreateUserParams{
			Name:              in.Name,
			Username:          in.Username,
			PasswordHash:      hash,
			Role:              in.Role,
			DivisionID:        in.DivisionID,
			CanManageTimeline: access.ManageTimeline,
			CanManageNotes:    access.ManageNotes,
		})
		if isUniqueViolation(err) {
			return ErrUsernameTaken
		}
		if err != nil {
			return err
		}
		after := map[string]any{
			"name": in.Name, "username": in.Username, "role": in.Role, "division_id": in.DivisionID,
		}
		for k, v := range access.audit() {
			after[k] = v
		}
		return record(ctx, q, actor, "user_created", id, nil, after)
	})
	return id, err
}

// Update mengubah nama, peran, dan divisi. Username sengaja tidak bisa diubah karena dipakai
// untuk login dan untuk mencocokkan data hasil migrasi.
func (s *Service) Update(ctx context.Context, actor Actor, id int64, in UpdateInput) error {
	in.Name = strings.TrimSpace(in.Name)
	if err := validateName(in.Name); err != nil {
		return err
	}
	if !validRole(in.Role) {
		return invalid("Peran tidak dikenal.")
	}

	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		managers, err := q.LockActiveManagers(ctx)
		if err != nil {
			return err
		}
		u, err := getForUpdate(ctx, q, id)
		if err != nil {
			return err
		}
		if err := guardService(actor, u); err != nil {
			return err
		}
		if actor.Service && in.Role == sqlc.UserRoleAdmin {
			return ErrServiceVsAdmin
		}
		if actor.Service && id == actor.ID && in.Role != u.Role {
			return ErrServiceSelf
		}
		// Akun layanan selalu Manajer (CHECK users_service_manager); peran lain lewat mematikan penandanya dulu.
		if u.IsService && in.Role != sqlc.UserRoleManager {
			return withField(invalid("Akun layanan selalu Manajer. Matikan penanda akun layanan dulu untuk mengganti perannya."), "role")
		}
		if err := ensureManagerRemains(u, in.Role, u.IsActive, len(managers)); err != nil {
			return err
		}
		// Divisi lama yang sudah nonaktif boleh tetap dipakai; hanya pindah ke divisi lain yang harus aktif.
		if in.DivisionID != u.DivisionID {
			if err := requireActiveDivision(ctx, q, in.DivisionID); err != nil {
				return err
			}
		}

		before, after := map[string]any{}, map[string]any{}
		if u.Name != in.Name {
			before["name"], after["name"] = u.Name, in.Name
		}
		if u.Role != in.Role {
			before["role"], after["role"] = u.Role, in.Role
		}
		if u.DivisionID != in.DivisionID {
			before["division_id"], after["division_id"] = u.DivisionID, in.DivisionID
		}
		// Setiap akses yang berubah dicatat sendiri, supaya Audit Log menyebut akses apa dan nilai sebelum
		// serta sesudahnya (revisi 38). Peran yang berganti dari Staf ikut mengosongkan aksesnya.
		old := Access{ManageTimeline: u.CanManageTimeline, ManageNotes: u.CanManageNotes}
		access := in.Access.apply(old).forRole(in.Role)
		oldMap, newMap := old.audit(), access.audit()
		for k, v := range newMap {
			if oldMap[k] != v {
				before[k], after[k] = oldMap[k], v
			}
		}
		if len(after) == 0 {
			return nil
		}

		if err := q.UpdateUserProfile(ctx, sqlc.UpdateUserProfileParams{
			ID: id, Name: in.Name, Role: in.Role, DivisionID: in.DivisionID,
			CanManageTimeline: access.ManageTimeline, CanManageNotes: access.ManageNotes,
		}); err != nil {
			return err
		}
		return record(ctx, q, actor, "user_updated", id, before, after)
	})
}

func (s *Service) SetActive(ctx context.Context, actor Actor, id int64, active bool) error {
	if !active && id == actor.ID {
		return ErrSelfDeactivate
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		managers, err := q.LockActiveManagers(ctx)
		if err != nil {
			return err
		}
		u, err := getForUpdate(ctx, q, id)
		if err != nil {
			return err
		}
		if err := guardService(actor, u); err != nil {
			return err
		}
		if u.IsActive == active {
			return nil
		}
		if err := ensureManagerRemains(u, u.Role, active, len(managers)); err != nil {
			return err
		}
		if err := q.SetUserActive(ctx, sqlc.SetUserActiveParams{ID: id, IsActive: active}); err != nil {
			return err
		}
		action := "user_activated"
		if !active {
			action = "user_deactivated"
		}
		return record(ctx, q, actor, action, id, nil, nil)
	})
}

// ResetPassword memasang password sementara, membuka kunci, dan mengakhiri semua sesi akun itu.
// Password tidak pernah ikut dicatat di audit log.
func (s *Service) ResetPassword(ctx context.Context, actor Actor, id int64, password string) error {
	if err := validatePassword(password); err != nil {
		return err
	}
	hash, err := auth.HashPassword(password)
	if err != nil {
		return err
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		u, err := getForUpdate(ctx, q, id)
		if err != nil {
			return err
		}
		if err := guardService(actor, u); err != nil {
			return err
		}
		if err := q.ResetUserPassword(ctx, sqlc.ResetUserPasswordParams{ID: id, PasswordHash: hash}); err != nil {
			return err
		}
		return record(ctx, q, actor, "password_reset", id, nil, nil)
	})
}

func (s *Service) Unlock(ctx context.Context, actor Actor, id int64) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		u, err := getForUpdate(ctx, q, id)
		if err != nil {
			return err
		}
		if err := guardService(actor, u); err != nil {
			return err
		}
		if err := q.UnlockUser(ctx, id); err != nil {
			return err
		}
		return record(ctx, q, actor, "user_unlocked", id, nil, nil)
	})
}

// RevokeSessions mengakhiri semua sesi akun lewat token_version (revisi 60). Handler menutup WebSocket akun itu
// sesudah commit; REST langsung menolak karena token_version dibaca ulang setiap request.
func (s *Service) RevokeSessions(ctx context.Context, actor Actor, id int64) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		u, err := getForUpdate(ctx, q, id)
		if err != nil {
			return err
		}
		if err := guardService(actor, u); err != nil {
			return err
		}
		if _, err := q.BumpTokenVersion(ctx, id); err != nil {
			return err
		}
		return record(ctx, q, actor, "sessions_revoked", id, nil, nil)
	})
}

// SetService menyalakan atau mematikan penanda akun layanan (revisi 60). Hanya Admin dan Manajer manusia (revisi 61);
// handler memeriksa perannya sebelum memanggil. Menyalakan menjadikan akun Manajer tanpa akses tambahan tersimpan.
// Akun sendiri ditolak, supaya pengelola tidak tanpa sengaja menjadikan dirinya akun layanan (dan Admin turun menjadi
// Manajer).
func (s *Service) SetService(ctx context.Context, actor Actor, id int64, on bool) error {
	if id == actor.ID {
		return ErrServiceSelfSet
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		managers, err := q.LockActiveManagers(ctx)
		if err != nil {
			return err
		}
		u, err := getForUpdate(ctx, q, id)
		if err != nil {
			return err
		}
		if u.IsService == on {
			return nil
		}
		before := map[string]any{"is_service": u.IsService}
		after := map[string]any{"is_service": on}
		if on && u.Role != sqlc.UserRoleManager {
			if err := ensureManagerRemains(u, sqlc.UserRoleManager, u.IsActive, len(managers)); err != nil {
				return err
			}
			before["role"], after["role"] = u.Role, sqlc.UserRoleManager
		}
		if err := q.SetUserService(ctx, sqlc.SetUserServiceParams{ID: id, IsService: on}); err != nil {
			return err
		}
		action := "user_service_on"
		if !on {
			action = "user_service_off"
		}
		return record(ctx, q, actor, action, id, before, after)
	})
}

func getForUpdate(ctx context.Context, q *sqlc.Queries, id int64) (sqlc.GetUserForUpdateRow, error) {
	u, err := q.GetUserForUpdate(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return u, ErrNotFound
	}
	return u, err
}

// ensureManagerRemains menolak perubahan yang membuat Admin dan Manajer aktif habis (S2-03).
// activeManagers adalah jumlah dari LockActiveManagers, yang sudah mengunci baris-baris itu.
func ensureManagerRemains(u sqlc.GetUserForUpdateRow, nextRole sqlc.UserRole, nextActive bool, activeManagers int) error {
	wasManager := u.IsActive && isManager(u.Role)
	stillManager := nextActive && isManager(nextRole)
	if wasManager && !stillManager && activeManagers <= 1 {
		return ErrLastManager
	}
	return nil
}

func isManager(r sqlc.UserRole) bool {
	return r == sqlc.UserRoleAdmin || r == sqlc.UserRoleManager
}

func validRole(r sqlc.UserRole) bool {
	return r == sqlc.UserRoleAdmin || r == sqlc.UserRoleManager || r == sqlc.UserRoleStaff
}

func validateName(name string) error {
	if name == "" {
		return invalid("Nama wajib diisi.")
	}
	if utf8.RuneCountInString(name) > 100 {
		return invalid("Nama maksimal 100 karakter.")
	}
	return nil
}

func validatePassword(p string) error {
	if utf8.RuneCountInString(p) < minPasswordLen {
		return invalid("Password minimal 6 karakter.")
	}
	if len(p) > maxPasswordLen {
		return invalid("Password terlalu panjang, maksimal 72 karakter.")
	}
	return nil
}

func requireActiveDivision(ctx context.Context, q *sqlc.Queries, id int64) error {
	_, err := q.GetActiveDivision(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return invalid("Divisi tidak ditemukan atau sudah nonaktif.")
	}
	return err
}

func isUniqueViolation(err error) bool {
	var pgErr *pgconn.PgError
	return errors.As(err, &pgErr) && pgErr.Code == "23505"
}

func record(ctx context.Context, q *sqlc.Queries, actor Actor, action string, target int64, before, after map[string]any) error {
	e := audit.Entry{
		ActorID:  &actor.ID,
		Action:   action,
		Entity:   "user",
		EntityID: strconv.FormatInt(target, 10),
		IP:       actor.IP,
	}
	if before != nil {
		e.Old = before
	}
	if after != nil {
		e.New = after
	}
	return audit.Record(ctx, q, e)
}
