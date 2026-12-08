-- Kebalikan 000032. Ditolak bila ada akun Direksi atau SPV, karena peran itu tidak ada di enum lama dan menebak
-- penggantinya bisa memberi hak yang salah. Divisi Admin dan akun layanan kembali dari cadangan; akun tanpa divisi
-- yang dibuat sesudah migrasi naik (tanpa cadangan) mendapat divisi aktif dengan id terkecil, dan namanya dicetak
-- sebagai NOTICE supaya bisa dirapikan lewat halaman Pengguna.
BEGIN;

-- Constraint dibuang dulu: users_division_by_role menolak divisi cadangan untuk Admin dan akun layanan. Pagar di
-- blok DO tetap membatalkan seluruh transaksi bila ada Direksi atau SPV.
ALTER TABLE users
  DROP CONSTRAINT users_division_by_role,
  DROP CONSTRAINT users_role_known,
  DROP CONSTRAINT users_access_staff_only,
  DROP CONSTRAINT users_service_manager;

DO $$
DECLARE
  r record;
  fallback bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM users WHERE role IN ('direksi', 'spv')) THEN
    RAISE EXCEPTION 'Migrasi turun 000032 ditolak: masih ada akun Direksi atau SPV. Ganti perannya lewat halaman Pengguna dulu.';
  END IF;
  SELECT id INTO fallback FROM divisions WHERE is_active ORDER BY id LIMIT 1;
  FOR r IN
    SELECT u.id, u.username FROM users u
    WHERE u.division_id IS NULL AND NOT EXISTS (
      SELECT 1 FROM org_migration_backup b
      WHERE b.tbl = 'users' AND b.col = 'division_id' AND b.row_id = u.id::text AND b.old IS NOT NULL)
  LOOP
    IF fallback IS NULL THEN
      RAISE EXCEPTION 'Migrasi turun 000032 ditolak: akun % tidak punya divisi dan tidak ada divisi aktif.', r.username;
    END IF;
    RAISE NOTICE 'Akun % tanpa cadangan divisi diberi divisi %.', r.username, fallback;
    UPDATE users SET division_id = fallback WHERE id = r.id;
  END LOOP;
END
$$;

UPDATE users u SET division_id = b.old::bigint
FROM org_migration_backup b
WHERE b.tbl = 'users' AND b.col = 'division_id' AND b.row_id = u.id::text AND u.division_id IS NULL;
ALTER TABLE users ALTER COLUMN division_id SET NOT NULL;

CREATE TYPE user_role AS ENUM ('admin', 'manager', 'staff');
ALTER TABLE users ALTER COLUMN role TYPE user_role USING role::user_role;
ALTER TABLE users
  ADD CONSTRAINT users_access_staff_only CHECK (role = 'staff' OR NOT (can_manage_timeline OR can_manage_notes)),
  ADD CONSTRAINT users_service_manager CHECK (NOT is_service OR role = 'manager');

DROP TABLE org_migration_backup;

COMMIT;
