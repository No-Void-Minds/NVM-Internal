-- name: GetUserForLogin :one
-- FOR UPDATE mengunci baris selama transaksi login, supaya dua percobaan bersamaan
-- tidak sama-sama membaca hitungan gagal yang lama.
SELECT id, name, username, password_hash, role, division_id, is_active, must_change_password,
       failed_login_count, lockout_level, locked_until, token_version, is_service
FROM users
WHERE lower(username) = lower(@username)
FOR UPDATE;

-- name: SaveLockState :exec
UPDATE users
SET failed_login_count = @failed_login_count,
    lockout_level      = @lockout_level,
    locked_until       = @locked_until
WHERE id = @id;

-- name: RecordLoginSuccess :exec
UPDATE users
SET failed_login_count = 0,
    lockout_level      = 0,
    locked_until       = NULL,
    last_login_at      = now()
WHERE id = @id;

-- name: GetSessionUser :one
-- grants: izin lihat yang berlaku (aturannya sama dengan ListActiveGrants), ikut di sini supaya aturan lihat tidak
-- menambah satu round trip di setiap request (revisi 68 P6, papan task).
SELECT u.id, u.name, u.username, u.role, u.division_id, COALESCE(d.name, '')::text AS division_name,
       COALESCE(d.dashboard_url, '')::text AS division_dashboard_url,
       u.is_active, u.must_change_password, u.token_version, u.job_title, u.avatar_id,
       u.can_manage_timeline, u.can_manage_notes, u.is_service,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('kind', r.kind, 'division', r.division_id, 'until', r.until))
                 FROM access_requests r
                 WHERE r.requester_id = u.id AND r.status = 'approved' AND r.until > now()
                   AND u.is_active AND r.requester_division_id = u.division_id), '[]')::jsonb AS grants,
       -- Revisi 78: daftar lihat divisi direksi pelaku dan divisi direksi lain, hanya untuk Direksi dan Sekretaris.
       (CASE WHEN u.role IN ('direksi', 'sekretaris') AND NOT u.is_service THEN
          COALESCE((SELECT array_agg(v.division_id ORDER BY v.division_id) FROM direksi_views v
                    JOIN divisions dv ON dv.id = v.division_id
                    WHERE v.direksi_id = u.division_id AND dv.deleted_at IS NULL AND NOT dv.is_direksi), '{}')
        ELSE '{}' END)::bigint[] AS direksi_sees,
       (CASE WHEN u.role IN ('direksi', 'sekretaris') AND NOT u.is_service THEN
          COALESCE((SELECT array_agg(p.id ORDER BY p.id) FROM divisions p
                    WHERE p.is_direksi AND p.deleted_at IS NULL AND p.id <> u.division_id), '{}')
        ELSE '{}' END)::bigint[] AS direksi_peers
FROM users u
LEFT JOIN divisions d ON d.id = u.division_id
WHERE u.id = @id;

-- name: ListServiceUserIDs :many
-- Akun layanan (revisi 60), juga yang nonaktif, supaya label "AI" tetap di riwayat lama.
SELECT id FROM users WHERE is_service ORDER BY id;

-- name: BumpTokenVersion :one
-- Sesi berakhir di semua perangkat, jadi langganan push akun ini ikut dihapus (revisi 64): perangkat yang
-- tidak login lagi tidak boleh terus menerima notifikasinya. Login ulang dengan akun yang sama mendaftarkannya lagi.
WITH push_gone AS (DELETE FROM push_subscriptions WHERE user_id = @id)
UPDATE users
SET token_version = token_version + 1
WHERE users.id = @id
RETURNING token_version;

-- name: GetPasswordHash :one
SELECT password_hash FROM users WHERE id = @id;

-- name: ChangePassword :one
-- token_version ikut naik supaya sesi di perangkat lain berakhir setelah password diganti.
-- Sesi berakhir di semua perangkat, jadi langganan push akun ini ikut dihapus (revisi 64): perangkat yang
-- tidak login lagi tidak boleh terus menerima notifikasinya. Login ulang dengan akun yang sama mendaftarkannya lagi.
WITH push_gone AS (DELETE FROM push_subscriptions WHERE user_id = @id)
UPDATE users
SET password_hash        = @password_hash,
    must_change_password = false,
    token_version        = token_version + 1
WHERE users.id = @id
RETURNING token_version;

-- name: InsertAuditLog :exec
INSERT INTO audit_logs (user_id, action, entity, entity_id, old_value, new_value, ip_address)
VALUES (@user_id, @action, @entity, @entity_id, @old_value, @new_value, @ip_address);
-- name: CreateUserSession :one
-- Waktu dari jam aplikasi, bukan now() database, supaya perbandingan idle tidak terganggu selisih jam dua mesin.
INSERT INTO user_sessions (user_id, created_at, last_seen_at) VALUES (@user_id, @now, @now) RETURNING id;

-- name: GetUserSession :one
-- user_id ikut dicocokkan supaya sid dari token akun lain tidak bisa dipakai.
SELECT created_at, last_seen_at FROM user_sessions WHERE id = @id AND user_id = @user_id;

-- name: TouchUserSession :exec
UPDATE user_sessions SET last_seen_at = @now WHERE id = @id;
