-- Revisi 68 P1 (docs/akses.md bagian 4): izin lihat divisi lain. Hanya menambah tabel dan melonggarkan notifications;
-- tidak ada baris lama yang diubah atau dihapus. PIC pinjaman ada di 000039.
BEGIN;

CREATE TABLE access_requests (
  id                    bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  requester_id          bigint NOT NULL REFERENCES users (id),
  division_id           bigint NOT NULL REFERENCES divisions (id),
  kind                  varchar(12) NOT NULL CHECK (kind IN ('timeline', 'task', 'aktivitas', 'arsip', 'whiteboard')),
  -- Divisi peminta saat meminta; izin gugur (void) bila peminta pindah divisi.
  requester_division_id bigint NOT NULL REFERENCES divisions (id),
  until                 timestamptz NOT NULL,
  note                  text CHECK (note IS NULL OR char_length(btrim(note)) BETWEEN 1 AND 300),
  status                varchar(10) NOT NULL DEFAULT 'pending'
                        CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled', 'revoked', 'void')),
  decided_by            bigint REFERENCES users (id),
  decided_at            timestamptz,
  reject_note           text CHECK (reject_note IS NULL OR char_length(btrim(reject_note)) BETWEEN 1 AND 300),
  ended_by              bigint REFERENCES users (id),
  ended_at              timestamptz,
  -- Pengingat sehari sebelum habis dikirim sekali.
  expiring_sent         boolean NOT NULL DEFAULT false,
  created_at            timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT access_requests_other_division CHECK (division_id <> requester_division_id),
  CONSTRAINT access_requests_reject_note CHECK (status <> 'rejected' OR reject_note IS NOT NULL)
);
-- Satu permintaan atau izin terbuka per orang, divisi, dan jenis. Izin yang lewat waktunya ditutup (void) saat orang
-- itu meminta lagi, karena now() tidak boleh dipakai di predikat indeks.
CREATE UNIQUE INDEX access_requests_one_open ON access_requests (requester_id, division_id, kind)
  WHERE status IN ('pending', 'approved');
CREATE INDEX access_requests_grants ON access_requests (requester_id, until) WHERE status = 'approved';
CREATE INDEX access_requests_division ON access_requests (division_id, status);
CREATE INDEX access_requests_until ON access_requests (until) WHERE status = 'approved';

-- Belum ada PIC pinjaman di migrasi ini: selalu false. 000039 menggantinya dengan pemeriksaan pic_borrows, jadi
-- task_visible dan semua query yang memanggilnya tidak berubah.
CREATE FUNCTION task_borrowed_into(task varchar, division bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$ SELECT false $$;

-- Satu tempat untuk aturan lihat task (docs/akses.md bagian 3): divisi yang terlihat (divisi sendiri dan izin),
-- pembuat, PIC task, PIC sub task, dan Manajer divisi PIC pinjaman (lead_division). Pemanggil yang melihat semua
-- divisi tidak memanggil fungsi ini.
CREATE FUNCTION task_visible(task varchar, task_division bigint, requested_by bigint, viewer bigint,
  divisions bigint[], lead_division bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT task_division = ANY(divisions)
    OR requested_by = viewer
    OR EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = task AND a.user_id = viewer)
    OR EXISTS (SELECT 1 FROM task_subtasks s JOIN subtask_assignees a ON a.subtask_id = s.id
               WHERE s.task_id = task AND a.user_id = viewer)
    OR (lead_division IS NOT NULL AND task_borrowed_into(task, lead_division));
$$;

ALTER TABLE notifications ALTER COLUMN task_id DROP NOT NULL;
ALTER TABLE notifications ADD COLUMN access_request_id bigint REFERENCES access_requests (id);
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'pic_task', 'pic_subtask', 'task_ready', 'task_revision', 'task_completed', 'request_check', 'request_delete',
  'request_rejected', 'request_done', 'reminder_stale',
  'access_request', 'access_approved', 'access_rejected', 'access_revoked', 'access_expiring'));
ALTER TABLE notifications ADD CONSTRAINT notifications_subject CHECK (
  CASE WHEN kind LIKE 'access\_%' THEN access_request_id IS NOT NULL AND task_id IS NULL
       ELSE task_id IS NOT NULL END);

COMMIT;
