-- Revisi 68 P4 (docs/akses.md bagian 4): PIC pinjaman lintas divisi. Hanya menambah tabel dan melonggarkan
-- notifications; tidak ada baris lama yang diubah atau dihapus.
BEGIN;

-- PIC dari divisi lain menunggu persetujuan Manajer divisinya di sini; baris task_assignees atau subtask_assignees
-- baru ditulis saat disetujui, jadi semua query PIC yang sudah ada tetap hanya melihat PIC aktif.
CREATE TABLE pic_borrows (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id      varchar(10) NOT NULL REFERENCES tasks (id),
  -- NULL: PIC task. Terisi: PIC sub task.
  subtask_id   bigint REFERENCES task_subtasks (id) ON DELETE CASCADE,
  user_id      bigint NOT NULL REFERENCES users (id),
  -- Divisi PIC saat diminta: Manajer divisi ini yang menyetujui, walau PIC pindah divisi sesudahnya.
  division_id  bigint NOT NULL REFERENCES divisions (id),
  requested_by bigint NOT NULL REFERENCES users (id),
  status       varchar(10) NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  decided_by   bigint REFERENCES users (id),
  decided_at   timestamptz,
  reject_note  text CHECK (reject_note IS NULL OR char_length(btrim(reject_note)) BETWEEN 1 AND 300),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pic_borrows_reject_note CHECK (status <> 'rejected' OR reject_note IS NOT NULL)
);
CREATE UNIQUE INDEX pic_borrows_one_open ON pic_borrows (task_id, COALESCE(subtask_id, 0), user_id)
  WHERE status IN ('pending', 'approved');
CREATE INDEX pic_borrows_division ON pic_borrows (division_id, status);
CREATE INDEX pic_borrows_task ON pic_borrows (task_id) WHERE status IN ('pending', 'approved');

-- PIC pinjaman yang disetujui dan masih memegang task atau sub task-nya: kartu task tampil di papan divisi PIC itu.
CREATE OR REPLACE FUNCTION task_borrowed_into(task varchar, division bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM pic_borrows b
    WHERE b.task_id = task AND b.division_id = division AND b.status = 'approved'
      AND CASE WHEN b.subtask_id IS NULL
               THEN EXISTS (SELECT 1 FROM task_assignees a WHERE a.task_id = b.task_id AND a.user_id = b.user_id)
               ELSE EXISTS (SELECT 1 FROM subtask_assignees a WHERE a.subtask_id = b.subtask_id AND a.user_id = b.user_id)
          END);
$$;

ALTER TABLE notifications ADD COLUMN borrow_id bigint REFERENCES pic_borrows (id);
ALTER TABLE notifications DROP CONSTRAINT notifications_kind_check;
ALTER TABLE notifications ADD CONSTRAINT notifications_kind_check CHECK (kind IN (
  'pic_task', 'pic_subtask', 'task_ready', 'task_revision', 'task_completed', 'request_check', 'request_delete',
  'request_rejected', 'request_done', 'reminder_stale',
  'access_request', 'access_approved', 'access_rejected', 'access_revoked', 'access_expiring',
  'borrow_request', 'borrow_approved', 'borrow_rejected'));
ALTER TABLE notifications ADD CONSTRAINT notifications_borrow CHECK (
  kind NOT LIKE 'borrow\_%' OR borrow_id IS NOT NULL);

COMMIT;
