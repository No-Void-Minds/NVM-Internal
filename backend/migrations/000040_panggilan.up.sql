-- Revisi 69 (docs/notifikasi.md bagian 13): Panggil tim. Hanya menambah tabel dan melonggarkan notifications; tidak
-- ada baris lama yang diubah atau dihapus.
BEGIN;

-- Satu baris per panggilan. Batas kirim (1 menit per orang, 5 menit untuk "Semua") dihitung dari tabel ini dan
-- notifikasinya, jadi tetap berlaku walau server di-restart. Tanpa DELETE: panggilan adalah riwayat.
CREATE TABLE calls (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  caller_id   bigint NOT NULL REFERENCES users (id),
  division_id bigint NOT NULL REFERENCES divisions (id),
  everyone    boolean NOT NULL,
  message     text NOT NULL DEFAULT '' CHECK (char_length(message) <= 200),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX calls_caller ON calls (caller_id, created_at);

ALTER TABLE notifications ADD COLUMN call_id bigint REFERENCES calls (id);
CREATE INDEX notifications_call ON notifications (call_id) WHERE call_id IS NOT NULL;
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'pic_task', 'pic_subtask', 'task_ready', 'task_revision', 'task_completed', 'request_check', 'request_delete',
  'request_rejected', 'request_done', 'reminder_stale',
  'access_request', 'access_approved', 'access_rejected', 'access_revoked', 'access_expiring',
  'borrow_request', 'borrow_approved', 'borrow_rejected', 'panggilan'));
ALTER TABLE notifications DROP CONSTRAINT notifications_subject;
ALTER TABLE notifications ADD CONSTRAINT notifications_subject CHECK (
  CASE WHEN kind LIKE 'access\_%' THEN access_request_id IS NOT NULL AND task_id IS NULL
       WHEN kind = 'panggilan' THEN call_id IS NOT NULL AND task_id IS NULL
       ELSE task_id IS NOT NULL END);

COMMIT;
