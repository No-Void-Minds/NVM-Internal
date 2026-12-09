-- name: UpsertPushSubscription :one
-- Endpoint yang sama dari akun lain (PC bersama) berpindah ke akun yang terakhir mendaftar, supaya notifikasi akun
-- sebelumnya tidak muncul di perangkat yang sekarang dipakai orang lain.
INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, device_label)
VALUES (@user_id, @endpoint, @p256dh, @auth, @device_label)
ON CONFLICT (endpoint) DO UPDATE
SET user_id      = EXCLUDED.user_id,
    p256dh       = EXCLUDED.p256dh,
    auth         = EXCLUDED.auth,
    device_label = EXCLUDED.device_label,
    created_at   = CASE WHEN push_subscriptions.user_id = EXCLUDED.user_id THEN push_subscriptions.created_at ELSE now() END,
    last_seen_at = now()
RETURNING id;

-- name: ListPushSubscriptions :many
SELECT id, device_label, created_at, last_seen_at FROM push_subscriptions
WHERE user_id = @user_id
ORDER BY last_seen_at DESC, id DESC;

-- name: DeleteMyPushSubscription :execrows
DELETE FROM push_subscriptions WHERE id = @id AND user_id = @user_id;

-- name: DeletePushSubscription :exec
DELETE FROM push_subscriptions WHERE id = @id;

-- name: PushTargets :many
-- Satu notifikasi ke semua perangkat penerimanya, kecuali jenis yang dimatikan untuk push. Task terhapus tetap
-- dikirim: request_done untuk "Minta dihapus" justru terjadi karena task-nya dihapus.
SELECT ps.id, ps.endpoint, ps.p256dh, ps.auth, n.kind, n.task_id, t.title AS task_title
FROM notifications n
JOIN tasks t ON t.id = n.task_id
JOIN push_subscriptions ps ON ps.user_id = n.user_id
LEFT JOIN notification_settings ns ON ns.user_id = n.user_id
WHERE n.id = @id AND n.read_at IS NULL
  AND NOT (n.kind = ANY(coalesce(ns.push_muted_kinds, '{}'::text[])));

-- name: CountOldPushSubscriptions :one
SELECT count(*) FROM push_subscriptions WHERE last_seen_at < @before;

-- name: DeleteOldPushSubscriptions :execrows
DELETE FROM push_subscriptions WHERE last_seen_at < @before;
