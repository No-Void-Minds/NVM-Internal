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
-- Revisi 73 dan 78: Direksi dan Sekretaris memimpin divisi direksinya, jadi ikut untuk task divisi itu saja. Akun layanan bukan pemimpin walau
-- berperan Manajer di Commerce.
SELECT u.id FROM tasks t
JOIN users u ON u.division_id = t.division_id AND u.is_active AND NOT u.is_service
WHERE t.id = @task_id AND (u.id = t.requested_by OR u.role IN ('manager', 'spv', 'direksi', 'sekretaris'));

-- name: TaskAndSubtaskPICIDs :many
SELECT ta.user_id FROM task_assignees ta WHERE ta.task_id = @task_id::varchar
UNION
SELECT sa.user_id FROM subtask_assignees sa JOIN task_subtasks s ON s.id = sa.subtask_id WHERE s.task_id = @task_id::varchar;

-- name: SubtaskPICIDs :many
SELECT user_id FROM subtask_assignees WHERE subtask_id = ANY(@subtask_ids::bigint[]);

-- name: ListNotifications :many
-- Revisi 68: notifikasi akses tidak punya task; judul task yang tidak lagi terlihat (izin habis, PIC dilepas) tidak
-- dikirim, ditandai task_visible.
SELECT n.id, n.kind, n.task_id, coalesce(t.title, '')::text AS task_title, coalesce(t.is_deleted, false)::bool AS task_deleted,
       n.subtask_id, st.title AS subtask_title, actor.name AS actor_name, n.created_at, n.read_at,
       t.division_id AS task_division_id, t.requested_by AS task_requested_by,
       -- Revisi 68 P4: penyetuju PIC pinjaman membaca judul task yang ia putuskan walau belum bisa melihat task-nya.
       (t.id IS NULL OR n.borrow_id IS NOT NULL OR @see_all::bool OR task_visible(t.id, t.division_id, t.requested_by, @user_id::bigint,
         @see_divisions::bigint[], sqlc.narg(lead_division)::bigint))::bool AS task_visible,
       n.request_id, r.kind AS request_kind, r.status AS request_status, r.reason AS request_reason,
       r.resolve_note AS request_resolve_note,
       n.access_request_id, ar.kind AS access_kind, ar.status AS access_status, ar.until AS access_until,
       ar.reject_note AS access_reject_note, ar.division_id AS access_division_id, ad.name AS access_division_name,
       ar.requester_id AS access_requester_id,
       n.borrow_id, b.status AS borrow_status, b.reject_note AS borrow_reject_note, bu.name AS borrow_user_name,
       b.division_id AS borrow_division_id, bd.name AS borrow_division_name, td.name AS task_division_name,
       -- Revisi 69: pesan panggilan; nama pemanggil sudah ada di actor_name.
       cl.message AS call_message,
       -- Revisi 81: sebutan di komentar Whiteboard. wb_gone: komentar, kartu, atau papannya sudah dihapus.
       n.wb_comment_id, wc.card_id AS wb_card_id, wcard.board_id AS wb_board_id, wb.title AS wb_board_title,
       wb.division_id AS wb_board_division_id, wc.body AS wb_comment_body,
       (wc.deleted_at IS NOT NULL OR wcard.deleted_at IS NOT NULL OR wb.deleted_at IS NOT NULL)::bool AS wb_gone
FROM notifications n
LEFT JOIN tasks t ON t.id = n.task_id
LEFT JOIN task_requests r ON r.id = n.request_id
LEFT JOIN task_subtasks st ON st.id = n.subtask_id
LEFT JOIN users actor ON actor.id = n.actor_id
LEFT JOIN access_requests ar ON ar.id = n.access_request_id
LEFT JOIN divisions ad ON ad.id = ar.division_id
LEFT JOIN pic_borrows b ON b.id = n.borrow_id
LEFT JOIN users bu ON bu.id = b.user_id
LEFT JOIN divisions bd ON bd.id = b.division_id
LEFT JOIN divisions td ON td.id = t.division_id
LEFT JOIN calls cl ON cl.id = n.call_id
LEFT JOIN wb_comments wc ON wc.id = n.wb_comment_id
LEFT JOIN wb_cards wcard ON wcard.id = wc.card_id
LEFT JOIN wb_boards wb ON wb.id = wcard.board_id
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

-- name: InsertStaleReminders :many
-- Pengingat task terbengkalai (revisi 64 N4, docs/notifikasi.md bagian 7). "Tanpa perubahan" berarti tidak ada baris
-- audit task sejak ambang, jadi centang sub task, lampiran, dan permintaan ikut dihitung aktivitas. Ulang paling cepat
-- setiap @repeat_after dan paling banyak 3 kali per orang per task sejak aktivitas terakhir; task yang bergerak lagi
-- lalu diam lagi mulai dari nol. Indeks unik harian membuat run ganda di hari yang sama tidak menggandakan.
WITH open_tasks AS (
  SELECT t.id, t.status, t.division_id, t.requested_by,
         coalesce((SELECT max(a.occurred_at) FROM audit_logs a WHERE a.entity = 'task' AND a.entity_id = t.id),
                  t.created_at) AS last_at
  FROM tasks t
  WHERE NOT t.is_deleted AND t.status IN ('on_progress', 'ready')
), stale AS (
  SELECT o.id, o.status, o.division_id, o.requested_by, o.last_at
  FROM open_tasks o
  WHERE (o.status = 'on_progress' AND o.last_at < @progress_before::timestamptz)
     OR (o.status = 'ready' AND o.last_at < @ready_before::timestamptz)
), targets AS (
  -- On Progress: PIC task. Ready: pembuat yang masih di divisi task dan pemimpin divisi task, sama dengan task_ready.
  SELECT s.id AS task_id, s.last_at, ta.user_id
  FROM stale s JOIN task_assignees ta ON ta.task_id = s.id
  WHERE s.status = 'on_progress'
  UNION
  SELECT s.id, s.last_at, u.id
  FROM stale s JOIN users u ON u.division_id = s.division_id AND NOT u.is_service
  WHERE s.status = 'ready' AND (u.id = s.requested_by OR u.role IN ('manager', 'spv', 'direksi', 'sekretaris'))
)
INSERT INTO notifications (user_id, kind, task_id, created_at)
SELECT g.user_id, 'reminder_stale', g.task_id, @now::timestamptz
FROM targets g
JOIN users u ON u.id = g.user_id AND u.is_active
LEFT JOIN notification_settings ns ON ns.user_id = g.user_id
WHERE coalesce(ns.reminder_enabled, true)
  AND (SELECT count(*) FROM notifications n
       WHERE n.user_id = g.user_id AND n.task_id = g.task_id AND n.kind = 'reminder_stale' AND n.created_at > g.last_at) < 3
  AND NOT EXISTS (SELECT 1 FROM notifications n
       WHERE n.user_id = g.user_id AND n.task_id = g.task_id AND n.kind = 'reminder_stale'
         AND n.created_at > @repeat_after::timestamptz)
ON CONFLICT DO NOTHING
RETURNING user_id, task_id;

-- name: GetNotificationSettings :one
SELECT push_muted_kinds, reminder_enabled FROM notification_settings WHERE user_id = @user_id;

-- name: SaveNotificationSettings :exec
INSERT INTO notification_settings (user_id, push_muted_kinds, reminder_enabled)
VALUES (@user_id, @push_muted_kinds::text[], @reminder_enabled)
ON CONFLICT (user_id) DO UPDATE
SET push_muted_kinds = EXCLUDED.push_muted_kinds, reminder_enabled = EXCLUDED.reminder_enabled;
