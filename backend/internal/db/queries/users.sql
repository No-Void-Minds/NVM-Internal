-- name: ListUsers :many
SELECT u.id, u.name, u.username, u.role, u.division_id, COALESCE(d.name, '')::text AS division_name,
       u.is_active, u.locked_until, u.last_login_at, u.created_at, u.job_title, u.avatar_id,
       u.can_manage_timeline, u.can_manage_notes, u.is_service
FROM users u
LEFT JOIN divisions d ON d.id = u.division_id
WHERE u.deleted_at IS NULL
ORDER BY u.is_active DESC, lower(u.name);

-- name: LockActiveKeepers :many
-- Mengunci semua baris Direksi dan Admin manusia aktif (revisi 63; sebelumnya Admin dan Manajer), selalu sebelum
-- mengunci akun sasaran dan dalam urutan id yang sama, supaya dua aksi bersamaan tidak sama-sama lolos cek pengelola
-- terakhir dan tidak saling menunggu.
SELECT id FROM users
WHERE is_active AND role IN ('direksi', 'admin') AND NOT is_service
ORDER BY id
FOR UPDATE;

-- name: GetUserForUpdate :one
-- Akun yang dihapus (revisi 66) tidak ditemukan, jadi semua aksi pengelolaan atasnya dijawab 404.
SELECT id, name, username, role, division_id, is_active, locked_until,
       can_manage_timeline, can_manage_notes, is_service
FROM users
WHERE id = @id AND deleted_at IS NULL
FOR UPDATE;

-- name: SetUserService :exec
-- Revisi 60 dan 63: akun layanan selalu Manajer tanpa divisi dan tanpa akses tambahan tersimpan (CHECK
-- users_service_manager, users_division_by_role, users_access_staff_only). Mematikan penanda memasang peran dan
-- divisi yang dipilih pengelola; akses tambahan tetap kosong dan bisa diberikan lewat form akun.
UPDATE users
SET is_service = @is_service,
    role = @role,
    division_id = sqlc.narg(division_id),
    can_manage_timeline = false,
    can_manage_notes = false
WHERE id = @id;

-- name: GetActiveDivision :one
SELECT id, name, is_direksi FROM divisions WHERE id = @id AND is_active;

-- name: ListActiveDireksiDivisions :many
-- Revisi 78: divisi direksi bisa lebih dari satu; form lama tanpa pilihan divisi memakai yang aktif bila hanya satu.
SELECT id FROM divisions WHERE is_direksi AND is_active AND deleted_at IS NULL ORDER BY id;

-- name: GetCommerceDivision :one
-- Revisi 73: akun layanan (cocom) tercatat di Commerce, dikenali dari namanya seperti migrasi 000033.
SELECT id FROM divisions WHERE lower(raw_name) = 'commerce' AND deleted_at IS NULL;

-- name: CreateUser :one
INSERT INTO users (raw_name, username, password_hash, role, division_id, must_change_password,
                   can_manage_timeline, can_manage_notes)
VALUES (@name, @username, @password_hash, @role, sqlc.narg(division_id), true,
        @can_manage_timeline, @can_manage_notes)
RETURNING id;

-- name: UpdateUserProfile :exec
UPDATE users
SET raw_name = @name, role = @role, division_id = sqlc.narg(division_id),
    can_manage_timeline = @can_manage_timeline, can_manage_notes = @can_manage_notes
WHERE id = @id;

-- name: SetUserActive :exec
-- token_version naik supaya sesi akun yang dinonaktifkan langsung berakhir (FR-AUTH-08).
-- Sesi berakhir di semua perangkat, jadi langganan push akun ini ikut dihapus (revisi 64): perangkat yang
-- tidak login lagi tidak boleh terus menerima notifikasinya. Login ulang dengan akun yang sama mendaftarkannya lagi.
WITH push_gone AS (DELETE FROM push_subscriptions WHERE user_id = @id)
UPDATE users
SET is_active = @is_active, token_version = token_version + 1
WHERE users.id = @id;

-- name: ResetUserPassword :exec
-- Sesi berakhir di semua perangkat, jadi langganan push akun ini ikut dihapus (revisi 64): perangkat yang
-- tidak login lagi tidak boleh terus menerima notifikasinya. Login ulang dengan akun yang sama mendaftarkannya lagi.
WITH push_gone AS (DELETE FROM push_subscriptions WHERE user_id = @id)
UPDATE users
SET password_hash        = @password_hash,
    must_change_password = true,
    token_version        = token_version + 1,
    failed_login_count   = 0,
    lockout_level        = 0,
    locked_until         = NULL
WHERE users.id = @id;

-- name: UnlockUser :exec
UPDATE users
SET failed_login_count = 0, lockout_level = 0, locked_until = NULL
WHERE id = @id;
-- name: GetOwnProfileForUpdate :one
SELECT id, name, job_title, avatar_id
FROM users
WHERE id = @id
FOR UPDATE;

-- name: UpdateOwnProfile :exec
-- Hanya nama dan jabatan. Divisi dan peran tetap lewat UpdateUserProfile oleh Admin atau Manajer.
UPDATE users
SET raw_name = @name, job_title = sqlc.narg(job_title)
WHERE id = @id;

-- name: SetUserAvatar :exec
UPDATE users
SET avatar_id = sqlc.narg(avatar_id)
WHERE id = @id;

-- name: GetUserAvatar :one
SELECT avatar_id FROM users WHERE id = @id;

-- name: GetPersonCard :one
-- Kartu profil (revisi 14) untuk semua pengguna yang login. Kolom dipilih satu per satu supaya username,
-- password, dan jejak login tidak pernah ikut terbaca.
SELECT u.id, u.name, COALESCE(d.name, '')::text AS division_name, u.job_title, u.role, u.is_active, u.avatar_id,
       (u.deleted_at IS NOT NULL)::bool AS deleted
FROM users u
LEFT JOIN divisions d ON d.id = u.division_id
WHERE u.id = @id;

-- name: MarkUserDeleted :exec
-- Revisi 66: hapus selalu berupa penanda, baris dan riwayatnya tetap. Hanya akun nonaktif (CHECK users_deleted_inactive).
UPDATE users SET deleted_at = now(), deleted_by = @actor_id
WHERE id = @id AND deleted_at IS NULL;
