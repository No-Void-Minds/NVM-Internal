-- Kembali ke aturan revisi 63. Notifikasi access_* dibuang (tidak punya arti tanpa tabelnya); jejak izin tetap di
-- audit log.
BEGIN;

DELETE FROM notifications WHERE kind LIKE 'access\_%';
ALTER TABLE notifications DROP CONSTRAINT notifications_subject;
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN ('pic_task', 'pic_subtask',
  'task_ready', 'task_revision', 'task_completed', 'request_check', 'request_delete', 'request_rejected',
  'request_done', 'reminder_stale'));
ALTER TABLE notifications DROP COLUMN access_request_id;
ALTER TABLE notifications ALTER COLUMN task_id SET NOT NULL;

DROP FUNCTION task_visible(varchar, bigint, bigint, bigint, bigint[], bigint);
DROP FUNCTION task_borrowed_into(varchar, bigint);
DROP TABLE access_requests;

COMMIT;
