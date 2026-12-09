-- Kebalikan 000034: kolom divisi Timeline dan Important Notes dibuang. Isi dan urutan catatan tetap; catatan dari
-- beberapa divisi bisa punya position yang sama, dan urutan id sebagai pemecah seri tetap berlaku.
BEGIN;

DROP INDEX timeline_notes_division_idx;
ALTER TABLE timeline_notes DROP COLUMN division_id;
DROP INDEX timeline_events_division_dates_idx;
ALTER TABLE timeline_events DROP COLUMN division_id;

COMMIT;
