-- Revisi 81: notifikasi "disebut di komentar" Whiteboard. Sebutan disimpan di body komentar sebagai <@id pengguna>,
-- jadi ganti nama tidak merusaknya; notifikasi menunjuk komentarnya dan ikut hilang bila kartu atau komentarnya
-- terhapus permanen.
BEGIN;

ALTER TABLE notifications ADD COLUMN wb_comment_id uuid REFERENCES wb_comments(id) ON DELETE CASCADE;
CREATE INDEX notifications_wb_comment ON notifications (wb_comment_id) WHERE wb_comment_id IS NOT NULL;

ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'pic_task', 'pic_subtask', 'task_ready', 'task_revision', 'task_completed', 'request_check', 'request_delete',
  'request_rejected', 'request_done', 'reminder_stale',
  'access_request', 'access_approved', 'access_rejected', 'access_revoked', 'access_expiring',
  'borrow_request', 'borrow_approved', 'borrow_rejected', 'panggilan', 'wb_mention'));
ALTER TABLE notifications DROP CONSTRAINT notifications_subject;
ALTER TABLE notifications ADD CONSTRAINT notifications_subject CHECK (
  CASE WHEN kind LIKE 'access\_%' THEN access_request_id IS NOT NULL AND task_id IS NULL
       WHEN kind = 'panggilan' THEN call_id IS NOT NULL AND task_id IS NULL
       WHEN kind = 'wb_mention' THEN wb_comment_id IS NOT NULL AND task_id IS NULL
       ELSE task_id IS NOT NULL END);

COMMIT;
