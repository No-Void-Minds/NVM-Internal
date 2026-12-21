-- Kembali ke 000044 (runbook, kembali darurat revisi 77 dan 78). Hanya bisa dengan satu divisi direksi yang aktif;
-- divisi direksi tambahan dikosongkan dan dihapus dulu lewat Pengaturan. Sekretaris menjadi Direksi nonaktif dengan
-- sesi dicabut, supaya tidak ada yang mendapat hak Direksi penuh, dan dicatat agar naik ulang memulihkannya. Daftar
-- lihat dibuang: sebelum revisi 78 Direksi melihat semua divisi, dan naik ulang mengisinya lagi.
BEGIN;

DO $$
DECLARE
  n       int;
  direksi bigint;
BEGIN
  SELECT count(*) INTO n FROM divisions WHERE is_direksi AND deleted_at IS NULL;
  IF n = 0 AND current_database() LIKE '%\_test' THEN
    RETURN;
  END IF;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Turun 000045 berhenti: ada % divisi direksi yang belum dihapus. Sisakan satu: kosongkan, nonaktifkan, dan hapus yang lain lewat Pengaturan.', n;
  END IF;
  SELECT id INTO direksi FROM divisions WHERE is_direksi AND deleted_at IS NULL;
  IF NOT (SELECT is_active FROM divisions WHERE id = direksi) THEN
    RAISE EXCEPTION 'Turun 000045 berhenti: divisi direksi id % nonaktif. Aktifkan dulu lewat Pengaturan.', direksi;
  END IF;

  -- Divisi direksi yang sudah dihapus menjadi divisi biasa yang dihapus; unique index lama hanya mengizinkan satu.
  INSERT INTO org_migration_backup (tbl, row_id, col, old)
  SELECT 'divisions', id::text, 'r78_direksi', 'true' FROM divisions WHERE is_direksi AND deleted_at IS NOT NULL
  ON CONFLICT (tbl, row_id, col) DO NOTHING;
  UPDATE divisions SET is_direksi = false WHERE is_direksi AND deleted_at IS NOT NULL;

  INSERT INTO org_migration_backup (tbl, row_id, col, old)
  SELECT 'users', id::text, 'r78_sekretaris', is_active::text FROM users WHERE role = 'sekretaris'
  ON CONFLICT (tbl, row_id, col) DO UPDATE SET old = EXCLUDED.old;
  DELETE FROM push_subscriptions WHERE user_id IN (SELECT id FROM users WHERE role = 'sekretaris');
  RAISE NOTICE 'Turun 000045: % akun Sekretaris menjadi Direksi nonaktif dan sesinya dicabut.',
    (SELECT count(*) FROM users WHERE role = 'sekretaris');
  UPDATE users SET role = 'direksi', is_active = false, token_version = token_version + 1 WHERE role = 'sekretaris';

  IF EXISTS (SELECT 1 FROM org_migration_backup WHERE tbl = 'divisions' AND col = 'r78_name' AND row_id = direksi::text)
     AND (SELECT lower(raw_name) FROM divisions WHERE id = direksi) = 'creative marketing' THEN
    IF EXISTS (SELECT 1 FROM divisions WHERE lower(raw_name) = 'direksi' AND deleted_at IS NULL) THEN
      RAISE EXCEPTION 'Turun 000045 berhenti: nama Direksi sudah dipakai divisi lain. Ganti namanya lewat Pengaturan dulu.';
    END IF;
    UPDATE divisions SET raw_name = 'Direksi' WHERE id = direksi;
  END IF;
  DELETE FROM org_migration_backup WHERE tbl = 'divisions' AND col = 'r78_name';
END
$$;

DROP TABLE direksi_views;

CREATE OR REPLACE FUNCTION users_direksi_division() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.role = 'direksi') IS DISTINCT FROM
     coalesce((SELECT is_direksi FROM divisions WHERE id = NEW.division_id), false) THEN
    RAISE EXCEPTION 'Akun Direksi harus di divisi Direksi, dan divisi Direksi hanya untuk akun Direksi.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'users_direksi_division';
  END IF;
  RETURN NEW;
END
$$;

ALTER TABLE divisions ADD CONSTRAINT divisions_direksi_active
  CHECK (NOT is_direksi OR (is_active AND deleted_at IS NULL));
CREATE UNIQUE INDEX divisions_one_direksi ON divisions (is_direksi) WHERE is_direksi;

ALTER TABLE users DROP CONSTRAINT users_role_known;
ALTER TABLE users ADD CONSTRAINT users_role_known CHECK (role IN ('direksi', 'admin', 'manager', 'spv', 'staff'));

COMMIT;
