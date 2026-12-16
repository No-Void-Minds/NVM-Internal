-- Kembali ke 000041 (runbook bagian 10, kembali darurat revisi 73). Akun Direksi dan akun AI kembali tanpa divisi.
-- Divisi Direksi, task, jadwal, dan papannya tidak dihapus: divisi itu menjadi divisi biasa bernama Direksi, dan
-- idnya dicatat supaya naik lagi memakai baris yang sama. Jadwal "Seluruh divisi" tetap ada sebagai jadwal divisi
-- Direksi.
BEGIN;

DO $$
DECLARE
  direksi bigint := (SELECT id FROM divisions WHERE is_direksi);
BEGIN
  IF direksi IS NOT NULL THEN
    INSERT INTO org_migration_backup (tbl, row_id, col, old) VALUES ('divisions', direksi::text, 'is_direksi', 'true')
    ON CONFLICT (tbl, row_id, col) DO UPDATE SET old = 'true';
    RAISE NOTICE 'Turun 000042: divisi Direksi (id %) tetap ada sebagai divisi biasa dengan % task, % jadwal, % papan.',
      direksi,
      (SELECT count(*) FROM tasks WHERE division_id = direksi),
      (SELECT count(*) FROM timeline_events WHERE division_id = direksi),
      (SELECT count(*) FROM wb_boards WHERE division_id = direksi);
  END IF;
  RAISE NOTICE 'Turun 000042: % jadwal Seluruh divisi menjadi jadwal divisi Direksi saja.',
    (SELECT count(*) FROM timeline_events WHERE scope = 'semua' AND NOT is_deleted);
END
$$;

DROP INDEX timeline_events_semua_idx;
ALTER TABLE timeline_events DROP CONSTRAINT timeline_events_scope_kind, DROP COLUMN scope;

DROP TRIGGER users_direksi_division ON users;
DROP FUNCTION users_direksi_division();

ALTER TABLE users DROP CONSTRAINT users_division_by_role;
UPDATE users SET division_id = NULL WHERE role = 'direksi' OR is_service;
ALTER TABLE users ADD CONSTRAINT users_division_by_role
  CHECK ((role IN ('direksi', 'admin') OR is_service) = (division_id IS NULL));

ALTER TABLE divisions DROP CONSTRAINT divisions_direksi_active;
DROP INDEX divisions_one_direksi;
ALTER TABLE divisions DROP COLUMN is_direksi;

COMMIT;
