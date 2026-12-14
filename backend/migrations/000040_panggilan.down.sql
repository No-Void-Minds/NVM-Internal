-- Kembali ke 000039. Notifikasi panggilan dibuang karena tidak punya arti tanpa tabelnya; jejaknya tetap di audit log.
BEGIN;

DELETE FROM notifications WHERE kind = 'panggilan';
ALTER TABLE notifications DROP CONSTRAINT notifications_subject;
ALTER TABLE notifications ADD CONSTRAINT notifications_subject CHECK (
  CASE WHEN kind LIKE 'access\_%' THEN access_request_id IS NOT NULL AND task_id IS NULL
       ELSE task_id IS NOT NULL END);
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'pic_task', 'pic_subtask', 'task_ready', 'task_revision', 'task_completed', 'request_check', 'request_delete',
  'request_rejected', 'request_done', 'reminder_stale',
  'access_request', 'access_approved', 'access_rejected', 'access_revoked', 'access_expiring',
  'borrow_request', 'borrow_approved', 'borrow_rejected'));
DROP INDEX notifications_call;
ALTER TABLE notifications DROP COLUMN call_id;
DROP TABLE calls;

COMMIT;
