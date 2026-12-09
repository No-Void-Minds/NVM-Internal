-- Kebalikan 000033: divisi task kembali dari cadangan, kolom divisi seri dan aktivitas dibuang. Task yang dibuat
-- sesudah migrasi naik tetap di divisi yang dipilih saat dibuat. Baris Commerce tidak dihapus (sudah ada sebelum
-- migrasi naik, kecuali di database test).
BEGIN;

UPDATE tasks t SET division_id = b.old::bigint
FROM org_migration_backup b
WHERE b.tbl = 'tasks' AND b.col = 'division_id' AND b.row_id = t.id;
DELETE FROM org_migration_backup WHERE tbl = 'tasks' AND col = 'division_id';

DROP INDEX daily_activities_division_date_idx;
ALTER TABLE daily_activities DROP COLUMN division_id;
ALTER TABLE task_series DROP COLUMN division_id;

COMMIT;
