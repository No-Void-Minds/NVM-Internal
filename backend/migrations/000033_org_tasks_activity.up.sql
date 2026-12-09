-- Revisi 63 tahap O2 (docs/organisasi.md bagian 5): data task dan Aktivitas lama masuk divisi Commerce, apa pun
-- divisi pembuatnya. Commerce harus sudah ada tepat satu baris (jawaban 2): migrasi tidak membuat baris baru dan
-- tidak mengubah akun. Divisi lama task disimpan di org_migration_backup supaya migrasi turun mengembalikannya.
-- task_series dan daily_activities mendapat division_id: kemunculan seri baru memakai divisi serinya, dan riwayat
-- aktivitas tidak ikut pindah saat orangnya pindah divisi.
BEGIN;

CREATE TEMP TABLE org_commerce (id bigint NOT NULL) ON COMMIT DROP;

DO $$
DECLARE
  n int;
BEGIN
  SELECT count(*) INTO n FROM divisions WHERE lower(name) = 'commerce';
  -- Database test (nama berakhiran _test, termasuk CI) dikosongkan setiap test dan tidak punya Commerce.
  -- Pengecualian ini tidak berlaku di dev dan produksi.
  IF n = 0 AND current_database() LIKE '%\_test' THEN
    INSERT INTO divisions (name) VALUES ('Commerce');
    n := 1;
  END IF;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Migrasi 000033 berhenti: harus ada tepat satu divisi bernama Commerce, ditemukan %. Buat atau rapikan lewat halaman Pengaturan dulu.', n;
  END IF;
  INSERT INTO org_commerce SELECT id FROM divisions WHERE lower(name) = 'commerce';
END
$$;

-- Semua task, termasuk yang dihapus lunak, supaya task yang dipulihkan nanti tidak kembali ke divisi lama.
INSERT INTO org_migration_backup (tbl, row_id, col, old)
SELECT 'tasks', t.id, 'division_id', t.division_id::text
FROM tasks t, org_commerce c WHERE t.division_id <> c.id;
UPDATE tasks t SET division_id = c.id FROM org_commerce c WHERE t.division_id <> c.id;

ALTER TABLE task_series ADD COLUMN division_id bigint REFERENCES divisions (id);
UPDATE task_series SET division_id = (SELECT id FROM org_commerce);
ALTER TABLE task_series ALTER COLUMN division_id SET NOT NULL;

ALTER TABLE daily_activities ADD COLUMN division_id bigint REFERENCES divisions (id);
UPDATE daily_activities SET division_id = (SELECT id FROM org_commerce);
ALTER TABLE daily_activities ALTER COLUMN division_id SET NOT NULL;
CREATE INDEX daily_activities_division_date_idx ON daily_activities (division_id, activity_date);

COMMIT;
