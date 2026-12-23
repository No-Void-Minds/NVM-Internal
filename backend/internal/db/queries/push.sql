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
-- dikirim: request_done untuk "Minta dihapus" justru terjadi karena task-nya dihapus. Pengingat izin akan habis
-- hanya di lonceng (revisi 68, jawaban e9). Panggilan (revisi 69) tidak bisa dimatikan, jadi lolos dari saringan
-- push_muted_kinds walau barisnya sempat memuatnya.
SELECT ps.id, ps.endpoint, ps.p256dh, ps.auth, n.kind, n.task_id, coalesce(t.title, '')::text AS task_title,
       ar.kind AS access_kind, ad.name AS access_division, ar.until AS access_until, td.name AS task_division,
       coalesce(caller.name, '')::text AS caller_name, coalesce(cl.message, '')::text AS call_message,
       coalesce(wb.title, '')::text AS wb_board_title, wcard.board_id AS wb_board_id, wc.card_id AS wb_card_id, n.wb_comment_id
FROM notifications n
LEFT JOIN tasks t ON t.id = n.task_id
LEFT JOIN divisions td ON td.id = t.division_id
LEFT JOIN access_requests ar ON ar.id = n.access_request_id
LEFT JOIN divisions ad ON ad.id = ar.division_id
JOIN push_subscriptions ps ON ps.user_id = n.user_id
LEFT JOIN notification_settings ns ON ns.user_id = n.user_id
LEFT JOIN calls cl ON cl.id = n.call_id
LEFT JOIN users caller ON caller.id = n.actor_id
LEFT JOIN wb_comments wc ON wc.id = n.wb_comment_id
LEFT JOIN wb_cards wcard ON wcard.id = wc.card_id
LEFT JOIN wb_boards wb ON wb.id = wcard.board_id
WHERE n.id = @id AND n.read_at IS NULL AND n.kind <> 'access_expiring'
  AND (n.kind = 'panggilan' OR NOT (n.kind = ANY(coalesce(ns.push_muted_kinds, '{}'::text[]))));

-- name: CountOldPushSubscriptions :one
SELECT count(*) FROM push_subscriptions WHERE last_seen_at < @before;

-- name: DeleteOldPushSubscriptions :execrows
DELETE FROM push_subscriptions WHERE last_seen_at < @before;
