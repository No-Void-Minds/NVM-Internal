-- name: InsertBorrow :one
-- Revisi 68 P4: PIC dari divisi lain. Status approved langsung bila pelaku penyetuju divisi PIC itu.
INSERT INTO pic_borrows (task_id, subtask_id, user_id, division_id, requested_by, status, decided_by, decided_at)
VALUES (@task_id, sqlc.narg(subtask_id), @user_id, @division_id, @requested_by, @status::varchar,
        sqlc.narg(decided_by), CASE WHEN @status::varchar = 'approved' THEN now() END)
RETURNING id;

-- name: GetBorrowForUpdate :one
SELECT b.id, b.task_id, b.subtask_id, b.user_id, b.division_id, b.requested_by, b.status::text AS status,
       u.is_active AS user_active, u.division_id AS user_division_now, t.is_deleted AS task_deleted
FROM pic_borrows b JOIN users u ON u.id = b.user_id JOIN tasks t ON t.id = b.task_id
WHERE b.id = @id FOR UPDATE OF b;

-- name: DecideBorrow :exec
UPDATE pic_borrows SET status = @status::varchar, decided_by = @actor_id, decided_at = now(),
  reject_note = sqlc.narg(reject_note)
WHERE id = @id;

-- name: WithdrawTaskBorrows :many
-- PIC pinjaman task yang dilepas dari form. Yang sudah disetujui ikut ditutup supaya orang yang sama bisa diminta lagi.
UPDATE pic_borrows SET status = 'withdrawn'
WHERE task_id = @task_id AND subtask_id IS NULL AND status IN ('pending', 'approved')
  AND NOT (user_id = ANY(@keep::bigint[]))
RETURNING user_id;

-- name: WithdrawSubtaskBorrows :exec
UPDATE pic_borrows SET status = 'withdrawn'
WHERE subtask_id = @subtask_id AND status IN ('pending', 'approved') AND user_id <> @keep::bigint;

-- name: WithdrawBorrowsOfTask :exec
-- Task dihapus: pinjaman yang belum diputus tidak lagi perlu dijawab.
UPDATE pic_borrows SET status = 'withdrawn' WHERE task_id = @task_id AND status = 'pending';

-- name: PendingBorrowIDs :many
-- PIC task yang masih menunggu, supaya form yang mengirimnya lagi tidak dianggap PIC baru.
SELECT user_id FROM pic_borrows WHERE task_id = @task_id AND subtask_id IS NULL AND status = 'pending';

-- name: PendingSubtaskBorrow :one
SELECT user_id FROM pic_borrows WHERE subtask_id = @subtask_id AND status = 'pending';

-- name: PendingBorrowsOfTask :many
-- Detail dan form: PIC pinjaman yang belum diputus, dengan nama divisinya untuk tanda "Menunggu persetujuan".
SELECT b.id, b.subtask_id, b.user_id, u.name, u.avatar_id, b.division_id, d.name AS division_name
FROM pic_borrows b JOIN users u ON u.id = b.user_id JOIN divisions d ON d.id = b.division_id
WHERE b.task_id = @task_id AND b.status = 'pending'
ORDER BY b.id;

-- name: ApprovedSeriesBorrow :one
-- Seri berulang (jawaban e7): PIC pinjaman yang pernah disetujui di seri ini tidak perlu disetujui lagi.
SELECT b.decided_by FROM pic_borrows b JOIN tasks t ON t.id = b.task_id
WHERE t.series_id = @series_id AND b.user_id = @user_id AND b.status = 'approved'
ORDER BY b.decided_at DESC LIMIT 1;

-- name: ListBorrows :many
-- Halaman Akses: pinjaman yang dibuat pelaku, atau ke divisi yang ia setujui (Manajer divisinya; Direksi untuk
-- divisi tanpa Manajer aktif, sama dengan AccessApprovers).
SELECT b.id, b.task_id, t.title AS task_title, b.subtask_id, s.title AS subtask_title,
       b.user_id, u.name AS user_name, b.division_id, d.name AS division_name,
       t.division_id AS task_division_id, td.name AS task_division_name,
       b.requested_by, ru.name AS requested_by_name, b.status::text AS status,
       b.decided_by, du.name AS decided_by_name, b.decided_at, b.reject_note, b.created_at,
       (b.requested_by = @user_id::bigint) AS mine,
       EXISTS (
  SELECT 1 FROM users me WHERE me.id = @user_id::bigint AND me.is_active AND NOT me.is_service AND (
    (me.role = 'manager' AND me.division_id = b.division_id)
    OR (me.role = 'direksi' AND NOT EXISTS (SELECT 1 FROM users m WHERE m.is_active AND NOT m.is_service
          AND m.deleted_at IS NULL AND m.role = 'manager' AND m.division_id = b.division_id)))) AS approver
FROM pic_borrows b
JOIN tasks t ON t.id = b.task_id
JOIN divisions td ON td.id = t.division_id
LEFT JOIN task_subtasks s ON s.id = b.subtask_id
JOIN users u ON u.id = b.user_id
JOIN divisions d ON d.id = b.division_id
JOIN users ru ON ru.id = b.requested_by
LEFT JOIN users du ON du.id = b.decided_by
WHERE NOT t.is_deleted AND (b.requested_by = @user_id::bigint OR EXISTS (
  SELECT 1 FROM users me WHERE me.id = @user_id::bigint AND me.is_active AND NOT me.is_service AND (
    (me.role = 'manager' AND me.division_id = b.division_id)
    OR (me.role = 'direksi' AND NOT EXISTS (SELECT 1 FROM users m WHERE m.is_active AND NOT m.is_service
          AND m.deleted_at IS NULL AND m.role = 'manager' AND m.division_id = b.division_id)))))
ORDER BY (b.status = 'pending') DESC, b.created_at DESC
LIMIT 300;

-- name: InsertBorrowNotifications :exec
INSERT INTO notifications (user_id, kind, task_id, subtask_id, borrow_id, actor_id)
SELECT u.id, @kind::varchar, b.task_id, b.subtask_id, b.id, sqlc.narg(actor_id)::bigint
FROM pic_borrows b JOIN users u ON u.id = ANY(@user_ids::bigint[])
WHERE b.id = @borrow_id AND u.is_active AND u.id IS DISTINCT FROM sqlc.narg(actor_id)::bigint;
