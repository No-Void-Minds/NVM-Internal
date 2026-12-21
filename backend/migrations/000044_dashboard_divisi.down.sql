-- Kolom ini tidak dirujuk tabel lain; tautan yang sudah diisi hilang bersamanya (jejaknya tetap di audit log).
BEGIN;
ALTER TABLE divisions DROP COLUMN IF EXISTS dashboard_url;
COMMIT;
