-- name: ListActiveGrants :many
-- Revisi 68: izin lihat yang berlaku, dibaca sekali per request yang butuh aturan lihat. Izin gugur bila pemiliknya
-- sudah pindah divisi atau nonaktif, tanpa perlu menyentuh barisnya.
SELECT r.kind::text AS kind, r.division_id, r.until FROM access_requests r
JOIN users u ON u.id = r.requester_id AND u.is_active AND u.division_id = r.requester_division_id
WHERE r.requester_id = @user_id AND r.status = 'approved' AND r.until > now()
ORDER BY r.division_id, r.kind;

-- name: CountAccessRequestsToday :one
SELECT count(*)::int FROM access_requests
WHERE requester_id = @user_id AND created_at >= @since::timestamptz;

-- name: VoidStaleAccess :exec
-- Izin yang sudah lewat waktunya, atau dibuat saat pemiliknya masih di divisi lain, ditutup saat ia meminta lagi,
-- supaya indeks satu-terbuka tidak menghalangi.
UPDATE access_requests SET status = 'void', ended_at = now()
WHERE requester_id = @user_id AND division_id = @division_id AND kind = @kind AND status IN ('pending', 'approved')
  AND ((status = 'approved' AND until <= now()) OR requester_division_id <> @requester_division_id::bigint);

-- name: OpenAccessRequest :one
SELECT id, status, until FROM access_requests
WHERE requester_id = @user_id AND division_id = @division_id AND kind = @kind AND status IN ('pending', 'approved');

-- name: InsertAccessRequest :one
INSERT INTO access_requests (requester_id, division_id, kind, requester_division_id, until, note)
VALUES (@requester_id, @division_id, @kind, @requester_division_id, @until, sqlc.narg(note))
RETURNING id;

-- name: GetAccessRequestForUpdate :one
SELECT r.id, r.requester_id, r.division_id, r.kind::text AS kind, r.requester_division_id, r.until, r.status::text AS status,
       u.division_id AS requester_division_now, u.is_active AS requester_active
FROM access_requests r JOIN users u ON u.id = r.requester_id
WHERE r.id = @id FOR UPDATE OF r;

-- name: DecideAccessRequest :exec
UPDATE access_requests SET status = @status, decided_by = @actor_id, decided_at = now(), reject_note = sqlc.narg(reject_note)
WHERE id = @id;

-- name: EndAccessRequest :exec
UPDATE access_requests SET status = @status, ended_by = sqlc.narg(actor_id), ended_at = now() WHERE id = @id;

-- name: AccessApprovers :many
-- Manajer manusia aktif divisi itu; bila tidak ada, Admin manusia aktif (revisi 73 jawaban c7, menggantikan Direksi).
SELECT u.id FROM users u
WHERE u.is_active AND NOT u.is_service AND u.deleted_at IS NULL
  AND ((u.role = 'manager' AND u.division_id = @division_id::bigint)
       OR (u.role = 'admin' AND NOT EXISTS (SELECT 1 FROM users m WHERE m.is_active AND NOT m.is_service
             AND m.deleted_at IS NULL AND m.role = 'manager' AND m.division_id = @division_id::bigint)));

-- name: ListAccessRequests :many
-- Halaman Akses: permintaan milik requester_id, atau ke divisi division_id (penyetuju); all_incoming untuk Direksi.
SELECT r.id, r.requester_id, ru.name AS requester_name, ru.role::text AS requester_role,
       r.requester_division_id, rd.name AS requester_division_name, ru.division_id AS requester_division_now,
       ru.is_active AS requester_active,
       r.division_id, d.name AS division_name, r.kind::text AS kind, r.until, r.note, r.status::text AS status,
       r.decided_by, du.name AS decided_by_name, r.decided_at, r.reject_note, r.ended_by, eu.name AS ended_by_name,
       r.ended_at, r.created_at
FROM access_requests r
JOIN users ru ON ru.id = r.requester_id
JOIN divisions rd ON rd.id = r.requester_division_id
JOIN divisions d ON d.id = r.division_id
LEFT JOIN users du ON du.id = r.decided_by
LEFT JOIN users eu ON eu.id = r.ended_by
WHERE (r.requester_id = sqlc.narg(requester_id)::bigint
       OR r.division_id = sqlc.narg(division_id)::bigint
       OR @all_incoming::bool)
ORDER BY (r.status = 'pending') DESC, r.created_at DESC
LIMIT 300;

-- name: AccessRequestsForDivision :many
-- Popup minta akses: permintaan terakhir pelaku ke divisi itu per jenis.
SELECT DISTINCT ON (r.kind) r.id, r.kind::text AS kind, r.status::text AS status, r.until, r.reject_note, r.created_at
FROM access_requests r
WHERE r.requester_id = @user_id AND r.division_id = @division_id
ORDER BY r.kind, r.created_at DESC;

-- name: AccessApproverNames :many
SELECT u.name, u.role::text AS role FROM users u
WHERE u.is_active AND NOT u.is_service AND u.deleted_at IS NULL
  AND ((u.role = 'manager' AND u.division_id = @division_id::bigint)
       OR (u.role = 'admin' AND NOT EXISTS (SELECT 1 FROM users m WHERE m.is_active AND NOT m.is_service
             AND m.deleted_at IS NULL AND m.role = 'manager' AND m.division_id = @division_id::bigint)))
ORDER BY u.role, lower(u.name);

-- name: ExpiredAccessSince :many
-- Pemilik izin yang habis di antara dua putaran job, untuk pesan access_changed ke halaman yang sedang terbuka.
SELECT DISTINCT requester_id FROM access_requests
WHERE status = 'approved' AND until > @since::timestamptz AND until <= @until::timestamptz;

-- name: ClaimExpiringAccess :many
-- Izin yang habis dalam 24 jam dan belum diingatkan; ditandai di query yang sama supaya job ganda tidak mengirim dua.
UPDATE access_requests SET expiring_sent = true
WHERE status = 'approved' AND NOT expiring_sent AND until > now() AND until <= now() + interval '24 hours'
RETURNING id, requester_id;

-- name: InsertAccessNotifications :exec
INSERT INTO notifications (user_id, kind, access_request_id, actor_id)
SELECT u.id, @kind::varchar, @access_request_id::bigint, sqlc.narg(actor_id)::bigint
FROM users u
WHERE u.id = ANY(@user_ids::bigint[]) AND u.is_active AND u.id IS DISTINCT FROM sqlc.narg(actor_id)::bigint;
