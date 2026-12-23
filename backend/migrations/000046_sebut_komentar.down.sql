-- Kembali ke 000045. Notifikasi sebutan dibuang; sebutan di komentar diubah jadi teks @Nama supaya aplikasi lama
-- tidak menampilkan <@id> mentah. Isi dipotong ke 2000 karakter karena nama bisa lebih panjang dari tokennya.
BEGIN;

DELETE FROM notifications WHERE kind = 'wb_mention';
ALTER TABLE notifications DROP CONSTRAINT notifications_subject;
ALTER TABLE notifications ADD CONSTRAINT notifications_subject CHECK (
  CASE WHEN kind LIKE 'access\_%' THEN access_request_id IS NOT NULL AND task_id IS NULL
       WHEN kind = 'panggilan' THEN call_id IS NOT NULL AND task_id IS NULL
       ELSE task_id IS NOT NULL END);
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'pic_task', 'pic_subtask', 'task_ready', 'task_revision', 'task_completed', 'request_check', 'request_delete',
  'request_rejected', 'request_done', 'reminder_stale',
  'access_request', 'access_approved', 'access_rejected', 'access_revoked', 'access_expiring',
  'borrow_request', 'borrow_approved', 'borrow_rejected', 'panggilan'));
DROP INDEX notifications_wb_comment;
ALTER TABLE notifications DROP COLUMN wb_comment_id;

-- Satu token per baris per putaran; berhenti saat tidak ada token yang penggunanya masih ada.
DO $$
BEGIN
  LOOP
    UPDATE wb_comments m SET body = left(replace(m.body, '<@' || u.id || '>', '@' || u.name), 2000)
    FROM users u
    WHERE m.body ~ '<@[0-9]+>' AND u.id = (substring(m.body FROM '<@([0-9]+)>'))::bigint;
    EXIT WHEN NOT FOUND;
  END LOOP;
END $$;

COMMIT;
