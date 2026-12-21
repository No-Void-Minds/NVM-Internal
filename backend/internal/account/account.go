// Package account berisi pengelolaan akun (FR-AUTH-04). Siapa boleh mengelola siapa ditentukan paket access
// (aturan level revisi 63); paket ini memegang validasi, transaksi, dan audit log.
package account

import (
	"context"
	"errors"
	"net/netip"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/jackc/pgx/v5/pgxpool"

	"nvm-internal/internal/access"
	"nvm-internal/internal/audit"
	"nvm-internal/internal/auth"
	"nvm-internal/internal/db/sqlc"
)

var (
	ErrNotFound      = errors.New("akun tidak ditemukan")
	ErrUsernameTaken = errors.New("username sudah dipakai")
	// ErrSelf: akun sendiri tidak dikelola lewat halaman Pengguna, termasuk peran, penanda, nonaktif, dan reset
	// password (keputusan 2026-12-08). Nama dan foto lewat halaman Profil, password lewat Ganti password.
	ErrSelf = errors.New("akun sendiri tidak bisa dikelola lewat halaman Pengguna")
	// ErrNotManageable: sasaran tidak di bawah level pelaku (access.CanManageAccount).
	ErrNotManageable = errors.New("akun ini tidak bisa kamu kelola")
	// ErrRoleNotAllowed: peran yang diberikan setara atau di atas level pelaku.
	ErrRoleNotAllowed = errors.New("peran ini tidak bisa kamu berikan")
	// ErrServiceNoSet: akun layanan tidak mengubah penanda siapa pun (revisi 61).
	ErrServiceNoSet = errors.New("akun layanan tidak bisa mengubah penanda akun layanan")
	ErrLastKeeper   = errors.New("harus ada minimal satu Direksi atau Admin manusia aktif")
	// ErrServiceNoDelete: hapus tidak bisa dipulihkan dari UI, jadi hanya manusia yang menghapus (revisi 66).
	ErrServiceNoDelete = errors.New("akun layanan tidak bisa menghapus data")
)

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

// Actor adalah akun yang melakukan aksi: dicatat sebagai pelaku di audit log, dan peran serta penandanya menentukan
// level pengelolaan.
type Actor struct {
	ID       int64
	IP       *netip.Addr
	Role     access.Role
	Division *int64
	Service  bool
}

func (a Actor) subject() access.Subject {
	return access.Subject{ID: a.ID, Role: a.Role, Division: a.Division, Service: a.Service}
}

type CreateInput struct {
	Name     string
	Username string
	Role     access.Role
	// Division wajib untuk Manajer, SPV, dan Staf, diabaikan untuk Direksi dan Admin.
	Division *int64
	Password string
	Access   Access
}

type UpdateInput struct {
	Name     string
	Role     access.Role
	Division *int64
	Access   AccessPatch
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

// Access adalah akses tambahan per pengguna (revisi 38). Hanya disimpan untuk Staf: peran lain selalu punya
// keduanya atau hanya membaca, jadi nilainya dikosongkan (CHECK users_access_staff_only).
type Access struct {
	ManageTimeline bool `json:"can_manage_timeline"`
	ManageNotes    bool `json:"can_manage_notes"`
}

func (a Access) forRole(role access.Role) Access {
	if role != access.RoleStaff {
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

// CanManage dipakai daftar Pengguna untuk menandai baris yang boleh dikelola pelaku; servis tetap memeriksa ulang.
func CanManage(actor Actor, id int64, role access.Role, service bool) bool {
	return access.CanManageAccount(actor.subject(), access.Account{ID: id, Role: role, Service: service})
}

// CanSetService: sama, untuk menu penanda akun layanan.
func CanSetService(actor Actor, id int64, role access.Role, service bool) bool {
	return access.CanSetService(actor.subject(), access.Account{ID: id, Role: role, Service: service})
}

// CanDelete: menu Hapus akun (revisi 66). Akun nonaktif yang boleh dikelola, bukan akun layanan, oleh manusia.
func CanDelete(actor Actor, id int64, role access.Role, service, active bool) bool {
	return !actor.Service && !service && !active && CanManage(actor, id, role, service)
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
	if !in.Role.Valid() {
		return 0, invalid("Peran tidak dikenal.")
	}
	if !access.CanAssignRole(actor.subject(), in.Role) {
		return 0, ErrRoleNotAllowed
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
		division, err := resolveDivision(ctx, q, in.Role, false, in.Division, nil)
		if err != nil {
			return err
		}
		id, err = q.CreateUser(ctx, sqlc.CreateUserParams{
			Name:              in.Name,
			Username:          in.Username,
			PasswordHash:      hash,
			Role:              in.Role,
			DivisionID:        int8Of(division),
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
			"name": in.Name, "username": in.Username, "role": in.Role, "division_id": division,
		}
		for k, v := range access.audit() {
			after[k] = v
		}
		return record(ctx, q, actor, "user_created", id, nil, after)
	})
	return id, err
}

// guard mengunci daftar pengelola tersisa (bila perlu) dan akun sasaran, lalu memeriksa level. Urutan kunci selalu
// pengelola dulu, sasaran kemudian, supaya dua aksi bersamaan tidak saling menunggu.
func guard(ctx context.Context, q *sqlc.Queries, actor Actor, id int64, lockKeepers bool) (sqlc.GetUserForUpdateRow, int, error) {
	var u sqlc.GetUserForUpdateRow
	if id == actor.ID {
		return u, 0, ErrSelf
	}
	keepers := 0
	if lockKeepers {
		rows, err := q.LockActiveKeepers(ctx)
		if err != nil {
			return u, 0, err
		}
		keepers = len(rows)
	}
	u, err := q.GetUserForUpdate(ctx, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return u, 0, ErrNotFound
	}
	if err != nil {
		return u, 0, err
	}
	if !access.CanManageAccount(actor.subject(), access.Account{ID: u.ID, Role: u.Role, Service: u.IsService}) {
		return u, 0, ErrNotManageable
	}
	return u, keepers, nil
}

// Update mengubah nama, peran, divisi, dan akses tambahan. Username sengaja tidak bisa diubah karena dipakai
// untuk login dan untuk mencocokkan data hasil migrasi.
// Update mengubah akun. scope true bila peran atau divisinya berubah: pemanggil menutup koneksi WebSocket akun itu,
// karena hak tulis Whiteboard di hub dihitung dari peran dan divisi (revisi 63 O4).
func (s *Service) Update(ctx context.Context, actor Actor, id int64, in UpdateInput) (scope bool, err error) {
	in.Name = strings.TrimSpace(in.Name)
	if err := validateName(in.Name); err != nil {
		return false, err
	}
	if !in.Role.Valid() {
		return false, invalid("Peran tidak dikenal.")
	}

	err = pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		u, keepers, err := guard(ctx, q, actor, id, true)
		if err != nil {
			return err
		}
		if in.Role != u.Role && !access.CanAssignRole(actor.subject(), in.Role) {
			return ErrRoleNotAllowed
		}
		// Akun layanan selalu Manajer (CHECK users_service_manager); peran lain lewat mematikan penandanya dulu.
		if u.IsService && in.Role != access.RoleManager {
			return withField(invalid("Akun layanan selalu Manajer. Matikan penanda akun layanan dulu untuk mengganti perannya."), "role")
		}
		if err := ensureKeeperRemains(u, in.Role, u.IsService, u.IsActive, keepers); err != nil {
			return err
		}
		old := ptrOf(u.DivisionID)
		division, err := resolveDivision(ctx, q, in.Role, u.IsService, in.Division, old)
		if err != nil {
			return err
		}

		before, after := map[string]any{}, map[string]any{}
		if u.Name != in.Name {
			before["name"], after["name"] = u.Name, in.Name
		}
		if u.Role != in.Role {
			before["role"], after["role"] = u.Role, in.Role
		}
		if !sameID(division, old) {
			before["division_id"], after["division_id"] = old, division
		}
		// Setiap akses yang berubah dicatat sendiri, supaya Audit Log menyebut akses apa dan nilai sebelum
		// serta sesudahnya (revisi 38). Peran yang berganti dari Staf ikut mengosongkan aksesnya.
		oldAccess := Access{ManageTimeline: u.CanManageTimeline, ManageNotes: u.CanManageNotes}
		newAccess := in.Access.apply(oldAccess).forRole(in.Role)
		oldMap, newMap := oldAccess.audit(), newAccess.audit()
		for k, v := range newMap {
			if oldMap[k] != v {
				before[k], after[k] = oldMap[k], v
			}
		}
		if len(after) == 0 {
			return nil
		}

		if err := q.UpdateUserProfile(ctx, sqlc.UpdateUserProfileParams{
			ID: id, Name: in.Name, Role: in.Role, DivisionID: int8Of(division),
			CanManageTimeline: newAccess.ManageTimeline, CanManageNotes: newAccess.ManageNotes,
		}); err != nil {
			return err
		}
		_, role := after["role"]
		_, div := after["division_id"]
		scope = role || div
		return record(ctx, q, actor, "user_updated", id, before, after)
	})
	return scope, err
}

func (s *Service) SetActive(ctx context.Context, actor Actor, id int64, active bool) error {
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		u, keepers, err := guard(ctx, q, actor, id, true)
		if err != nil {
			return err
		}
		if u.IsActive == active {
			return nil
		}
		if err := ensureKeeperRemains(u, u.Role, u.IsService, active, keepers); err != nil {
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

// Delete menandai akun nonaktif sebagai dihapus (revisi 66, docs/hapus.md). Barisnya tetap, jadi riwayat utuh dan
// username tidak bisa dipakai lagi. confirm harus sama dengan username, juga untuk pemanggil API.
func (s *Service) Delete(ctx context.Context, actor Actor, id int64, confirm string) error {
	if actor.Service {
		return ErrServiceNoDelete
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		u, keepers, err := guard(ctx, q, actor, id, true)
		if err != nil {
			return err
		}
		if u.IsActive {
			return invalid("Nonaktifkan akun ini dulu sebelum menghapusnya.")
		}
		if u.IsService {
			return invalid("Akun layanan tidak bisa dihapus.")
		}
		if !strings.EqualFold(strings.TrimSpace(confirm), u.Username) {
			return invalidField("confirm", "Ketik username "+u.Username+" persis untuk menghapus.")
		}
		// Akun yang dihapus selalu nonaktif, jadi tidak pernah dihitung penjaga; pagar ini menjaga aturannya tetap
		// berlaku tanpa bergantung pada aturan nonaktif.
		if keepers == 0 {
			return ErrLastKeeper
		}
		if err := q.MarkUserDeleted(ctx, sqlc.MarkUserDeletedParams{ID: id, ActorID: pgtype.Int8{Int64: actor.ID, Valid: true}}); err != nil {
			return err
		}
		return record(ctx, q, actor, "user_deleted", id, map[string]any{
			"name": u.Name, "username": u.Username, "role": u.Role, "division_id": ptrOf(u.DivisionID),
		}, nil)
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
		if _, _, err := guard(ctx, q, actor, id, false); err != nil {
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
		if _, _, err := guard(ctx, q, actor, id, false); err != nil {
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
		if _, _, err := guard(ctx, q, actor, id, false); err != nil {
			return err
		}
		if _, err := q.BumpTokenVersion(ctx, id); err != nil {
			return err
		}
		return record(ctx, q, actor, "sessions_revoked", id, nil, nil)
	})
}

// ServiceOff: peran dan divisi akun sesudah penanda layanan dimatikan. Akun layanan berperan Manajer tanpa
// divisi, jadi mematikannya harus menyebut peran yang boleh diberikan pelaku dan divisinya (revisi 63), bukan
// menjadikannya Manajer manusia secara diam-diam.
type ServiceOff struct {
	Role     access.Role
	Division *int64
}

// SetService menyalakan atau mematikan penanda akun layanan (revisi 60, 61, dan 63). Menyalakan menjadikan akun
// Manajer di divisi Commerce (revisi 73) tanpa akses tambahan tersimpan.
func (s *Service) SetService(ctx context.Context, actor Actor, id int64, on bool, off ServiceOff) error {
	if actor.Service {
		return ErrServiceNoSet
	}
	if !on {
		if !off.Role.Valid() {
			return withField(invalid("Pilih peran akun ini sesudah penanda akun layanan dimatikan."), "role")
		}
		if !access.CanAssignRole(actor.subject(), off.Role) {
			return ErrRoleNotAllowed
		}
	}
	return pgx.BeginFunc(ctx, s.pool, func(tx pgx.Tx) error {
		q := sqlc.New(tx)
		u, keepers, err := guard(ctx, q, actor, id, true)
		if err != nil {
			return err
		}
		if !access.CanSetService(actor.subject(), access.Account{ID: u.ID, Role: u.Role, Service: u.IsService}) {
			return ErrNotManageable
		}
		if u.IsService == on {
			return nil
		}
		role, division, inDivision := access.RoleManager, (*int64)(nil), (*int64)(nil)
		if !on {
			role, inDivision = off.Role, off.Division
		}
		if division, err = resolveDivision(ctx, q, role, on, inDivision, nil); err != nil {
			return err
		}
		if err := ensureKeeperRemains(u, role, on, u.IsActive, keepers); err != nil {
			return err
		}
		before := map[string]any{"is_service": u.IsService}
		after := map[string]any{"is_service": on}
		if role != u.Role {
			before["role"], after["role"] = u.Role, role
		}
		if old := ptrOf(u.DivisionID); !sameID(old, division) {
			before["division_id"], after["division_id"] = old, division
		}
		if err := q.SetUserService(ctx, sqlc.SetUserServiceParams{
			ID: id, IsService: on, Role: role, DivisionID: int8Of(division),
		}); err != nil {
			return err
		}
		action := "user_service_on"
		if !on {
			action = "user_service_off"
		}
		return record(ctx, q, actor, action, id, before, after)
	})
}

// ensureKeeperRemains menolak perubahan yang membuat Direksi dan Admin manusia aktif habis (revisi 63, menggantikan
// "Admin atau Manajer" dari S2-03). keepers adalah jumlah dari LockActiveKeepers, yang sudah mengunci baris itu.
func ensureKeeperRemains(u sqlc.GetUserForUpdateRow, nextRole access.Role, nextService, nextActive bool, keepers int) error {
	was := u.IsActive && access.Keeper(u.Role, u.IsService)
	still := nextActive && access.Keeper(nextRole, nextService)
	if was && !still && keepers <= 1 {
		return ErrLastKeeper
	}
	return nil
}

// resolveDivision: divisi yang disimpan untuk peran itu (revisi 73 dan 78). Akun layanan selalu di Commerce; Admin
// tanpa divisi. Direksi dan Sekretaris memilih divisi direksi aktif (e3); tanpa pilihan dipakai divisi lamanya atau
// satu-satunya divisi direksi aktif. Peran lain wajib memilih divisi aktif selain divisi direksi. Divisi lama yang
// sudah nonaktif (old) boleh tetap dipakai.
func resolveDivision(ctx context.Context, q *sqlc.Queries, role access.Role, service bool, in, old *int64) (*int64, error) {
	direksiRole := role == access.RoleDireksi || role == access.RoleSekretaris
	switch {
	case service:
		id, err := q.GetCommerceDivision(ctx)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, invalid("Divisi Commerce tidak ditemukan. Akun AI selalu tercatat di Commerce, jadi buat atau pulihkan divisi itu dulu.")
		}
		return &id, err
	case !role.HasDivision():
		return nil, nil
	case direksiRole && in == nil && old != nil:
		if isDireksi, err := q.DivisionIsDireksi(ctx, *old); err != nil || isDireksi {
			return old, err
		}
		fallthrough
	case direksiRole && in == nil:
		ids, err := q.ListActiveDireksiDivisions(ctx)
		if err != nil {
			return nil, err
		}
		if len(ids) != 1 {
			return nil, withField(invalid("Pilih divisi direksi untuk akun Direksi dan Sekretaris."), "division_id")
		}
		return &ids[0], nil
	case in == nil:
		return nil, withField(invalid("Pilih divisi untuk Manajer, SPV, dan Staf."), "division_id")
	}
	var isDireksi bool
	if sameID(in, old) {
		v, err := q.DivisionIsDireksi(ctx, *in)
		if err != nil {
			return nil, err
		}
		isDireksi = v
	} else {
		d, err := q.GetActiveDivision(ctx, *in)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, withField(invalid("Divisi tidak ditemukan atau sudah nonaktif."), "division_id")
		}
		if err != nil {
			return nil, err
		}
		isDireksi = d.IsDireksi
	}
	if direksiRole && !isDireksi {
		return nil, withField(invalid("Akun Direksi dan Sekretaris harus di divisi direksi."), "division_id")
	}
	if !direksiRole && isDireksi {
		return nil, withField(invalid("Divisi direksi hanya untuk akun Direksi dan Sekretaris."), "division_id")
	}
	return in, nil
}

func int8Of(v *int64) pgtype.Int8 {
	if v == nil {
		return pgtype.Int8{}
	}
	return pgtype.Int8{Int64: *v, Valid: true}
}

func ptrOf(v pgtype.Int8) *int64 {
	if !v.Valid {
		return nil
	}
	return &v.Int64
}

func sameID(a, b *int64) bool {
	return (a == nil && b == nil) || (a != nil && b != nil && *a == *b)
}

func validateName(name string) error {
	if name == "" {
		return invalid("Nama wajib diisi.")
	}
	if utf8.RuneCountInString(name) > 100 {
		return invalid("Nama maksimal 100 karakter.")
	}
	if HasDeletedMark(name) {
		return invalid(DeletedMarkMessage)
	}
	return nil
}

// DeletedMarkMessage: tanda (dihapus) dipasang database pada data yang dihapus (revisi 66), jadi nama hidup tidak
// boleh memakainya supaya tidak menyamar sebagai data terhapus.
const DeletedMarkMessage = "Nama tidak boleh diakhiri \"(dihapus)\"."

func HasDeletedMark(name string) bool {
	return strings.HasSuffix(strings.ToLower(strings.TrimSpace(name)), "(dihapus)")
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
