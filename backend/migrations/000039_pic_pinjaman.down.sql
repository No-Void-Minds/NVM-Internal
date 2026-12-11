-- Kembali ke 000038. PIC pinjaman yang masih menunggu menjadi PIC aktif biasa, supaya tidak ada task yang kehilangan
-- PIC-nya. Notifikasi borrow_* dibuang karena tidak punya arti tanpa tabelnya.
BEGIN;

INSERT INTO task_assignees (task_id, user_id, assigned_by)
SELECT b.task_id, b.user_id, b.requested_by FROM pic_borrows b
WHERE b.status = 'pending' AND b.subtask_id IS NULL
ON CONFLICT DO NOTHING;
INSERT INTO subtask_assignees (subtask_id, user_id, assigned_by)
SELECT b.subtask_id, b.user_id, b.requested_by FROM pic_borrows b
WHERE b.status = 'pending' AND b.subtask_id IS NOT NULL
ON CONFLICT DO NOTHING;

DELETE FROM notifications WHERE kind LIKE 'borrow\_%';
ALTER TABLE notifications DROP CONSTRAINT notifications_borrow;
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'pic_task', 'pic_subtask', 'task_ready', 'task_revision', 'task_completed', 'request_check', 'request_delete',
  'request_rejected', 'request_done', 'reminder_stale',
  'access_request', 'access_approved', 'access_rejected', 'access_revoked', 'access_expiring'));
ALTER TABLE notifications DROP COLUMN borrow_id;

CREATE OR REPLACE FUNCTION task_borrowed_into(task varchar, division bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT false $$;
DROP TABLE pic_borrows;

COMMIT;
