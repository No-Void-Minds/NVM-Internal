-- name: CallTargets :many
-- Revisi 69: yang bisa dipanggil di satu divisi. Akun layanan, nonaktif, terhapus, dan pemanggil sendiri tidak ikut.
SELECT u.id, u.name, u.username, u.role::text AS role, u.avatar_id
FROM users u
WHERE u.division_id = @division_id AND u.is_active AND NOT u.is_service AND u.deleted_at IS NULL
  AND u.id <> @caller_id
ORDER BY lower(u.name), u.id;

-- name: LockCaller :exec
-- Dua panggilan bersamaan dari orang yang sama antre di sini, supaya batas kirimnya tidak bisa dilewati.
SELECT pg_advisory_xact_lock(69, @caller_id::int);

-- name: RecentCallTargets :many
-- Orang yang sudah dipanggil pemanggil ini kurang dari 1 menit lalu, termasuk lewat "Semua anggota divisi".
SELECT n.user_id, u.name, max(c.created_at)::timestamptz AS called_at
FROM notifications n
JOIN calls c ON c.id = n.call_id
JOIN users u ON u.id = n.user_id
WHERE c.caller_id = @caller_id AND n.user_id = ANY(@user_ids::bigint[])
  AND c.created_at > now() - interval '1 minute'
GROUP BY n.user_id, u.name
ORDER BY lower(u.name);

-- name: LastEveryoneCall :one
-- Panggilan "Semua anggota divisi" terakhir pemanggil ini dalam 5 menit; NULL bila tidak ada.
SELECT max(created_at)::timestamptz AS called_at FROM calls
WHERE caller_id = @caller_id AND everyone AND created_at > now() - interval '5 minutes';

-- name: InsertCall :one
INSERT INTO calls (caller_id, division_id, everyone, message)
VALUES (@caller_id, @division_id, @everyone, @message)
RETURNING id, created_at;

-- name: InsertCallNotifications :many
-- Penerima disaring lagi dengan aturan CallTargets, jadi id yang dikirim klien tidak bisa melebarkan sasaran.
INSERT INTO notifications (user_id, kind, call_id, actor_id)
SELECT u.id, 'panggilan', @call_id, @caller_id
FROM users u
WHERE u.id = ANY(@user_ids::bigint[]) AND u.division_id = @division_id AND u.is_active AND NOT u.is_service
  AND u.deleted_at IS NULL AND u.id <> @caller_id
RETURNING user_id;

-- name: CallDivisionActive :one
SELECT is_active FROM divisions WHERE id = @id AND deleted_at IS NULL;
