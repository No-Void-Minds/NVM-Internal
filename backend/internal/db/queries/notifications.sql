-- name: InsertNotifications :exec
-- Penerima disaring di sini, satu tempat untuk semua kejadian (docs/notifikasi.md bagian 3): akun aktif, bukan
-- pelaku, tanpa duplikat. Notifikasi PIC task dan PIC sub task untuk task yang sama hanya dikirim sekali per orang
-- per transaksi (mis. task baru dengan lima sub task untuk orang yang sama); now() adalah waktu mulai transaksi,
-- jadi created_at yang sama berarti transaksi yang sama.
INSERT INTO notifications (user_id, kind, task_id, subtask_id, request_id, actor_id)
SELECT u.id, @kind::varchar, @task_id::varchar, sqlc.narg(subtask_id)::bigint, sqlc.narg(request_id)::bigint,
       sqlc.narg(actor_id)::bigint
FROM users u
WHERE u.id = ANY(@user_ids::bigint[]) AND u.is_active
  AND u.id IS DISTINCT FROM sqlc.narg(actor_id)::bigint
  AND NOT (@kind::varchar IN ('pic_task', 'pic_subtask') AND EXISTS (
    SELECT 1 FROM notifications n
    WHERE n.user_id = u.id AND n.task_id = @task_id::varchar AND n.kind IN ('pic_task', 'pic_subtask')
      AND n.created_at = now()));

-- name: ReadyRecipients :many
-- Task masuk Ready: pembuat yang masih di divisi task (hak pembuat berlaku, revisi 63 O2) dan pemimpin divisi task.
-- Direksi tidak ikut (jawaban N0 nomor 2). Akun layanan tidak berdivisi, jadi tidak pernah cocok.
SELECT u.id FROM tasks t
JOIN users u ON u.division_id = t.division_id AND u.is_active
WHERE t.id = @task_id AND (u.id = t.requested_by OR u.role IN ('manager', 'spv'));

-- name: TaskAndSubtaskPICIDs :many
SELECT ta.user_id FROM task_assignees ta WHERE ta.task_id = @task_id::varchar
UNION
SELECT sa.user_id FROM subtask_assignees sa JOIN task_subtasks s ON s.id = sa.subtask_id WHERE s.task_id = @task_id::varchar;

-- name: SubtaskPICIDs :many
SELECT user_id FROM subtask_assignees WHERE subtask_id = ANY(@subtask_ids::bigint[]);

-- name: ListNotifications :many
SELECT n.id, n.kind, n.task_id, t.title AS task_title, t.is_deleted AS task_deleted, n.subtask_id,
       st.title AS subtask_title, actor.name AS actor_name, n.created_at, n.read_at,
       t.division_id AS task_division_id, t.requested_by AS task_requested_by,
       n.request_id, r.kind AS request_kind, r.status AS request_status, r.reason AS request_reason,
       r.resolve_note AS request_resolve_note
FROM notifications n
JOIN tasks t ON t.id = n.task_id
LEFT JOIN task_requests r ON r.id = n.request_id
LEFT JOIN task_subtasks st ON st.id = n.subtask_id
LEFT JOIN users actor ON actor.id = n.actor_id
WHERE n.user_id = @user_id AND (sqlc.narg(before)::bigint IS NULL OR n.id < sqlc.narg(before)::bigint)
ORDER BY n.id DESC
LIMIT @lim;

-- name: CountUnreadNotifications :one
SELECT count(*)::int FROM notifications WHERE user_id = @user_id AND read_at IS NULL;

-- name: MarkNotificationRead :one
-- Notifikasi orang lain tidak cocok, jadi handler menjawab 404 dan id tidak bisa ditebak.
UPDATE notifications SET read_at = coalesce(read_at, now())
WHERE id = @id AND user_id = @user_id
RETURNING id;

-- name: MarkAllNotificationsRead :exec
UPDATE notifications SET read_at = now() WHERE user_id = @user_id AND read_at IS NULL;

-- name: CountOldNotifications :one
SELECT count(*) FROM notifications WHERE created_at < @before;

-- name: DeleteOldNotifications :execrows
DELETE FROM notifications WHERE created_at < @before;
