-- Revisi 63 tahap O1 (docs/organisasi.md): peran Direksi dan SPV, dan Direksi, Admin, serta akun layanan tidak
-- terikat divisi. Peran menjadi varchar dengan CHECK, bukan enum, karena nilai enum Postgres tidak bisa dibuang
-- dan migrasi turun harus bisa dijalankan. Akun Commerce dan akun lain tidak disentuh selain divisi Admin dan akun
-- layanan, yang nilai lamanya disimpan di org_migration_backup supaya migrasi turun mengembalikannya persis.
BEGIN;

-- Cadangan nilai yang ditimpa migrasi revisi 63 (000032 sampai 000035). Bukan untuk aplikasi: hak app dicabut di
-- bawah, karena ALTER DEFAULT PRIVILEGES di 00-bootstrap.sql otomatis memberi app hak pada tabel baru.
CREATE TABLE org_migration_backup (
  tbl    text NOT NULL,
  row_id text NOT NULL,
  col    text NOT NULL,
  old    text,
  PRIMARY KEY (tbl, row_id, col)
);

DO $$
BEGIN
  -- Role app hanya ada di produksi; dev dan test memakai satu role.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'nvm_internal_app') THEN
    EXECUTE 'REVOKE ALL ON org_migration_backup FROM nvm_internal_app';
  END IF;
END
$$;

ALTER TABLE users
  DROP CONSTRAINT users_access_staff_only,
  DROP CONSTRAINT users_service_manager;
ALTER TABLE users ALTER COLUMN role TYPE varchar(20) USING role::text;
DROP TYPE user_role;

INSERT INTO org_migration_backup (tbl, row_id, col, old)
SELECT 'users', id::text, 'division_id', division_id::text FROM users WHERE role = 'admin' OR is_service;

ALTER TABLE users ALTER COLUMN division_id DROP NOT NULL;
UPDATE users SET division_id = NULL WHERE role = 'admin' OR is_service;

ALTER TABLE users
  ADD CONSTRAINT users_role_known CHECK (role IN ('direksi', 'admin', 'manager', 'spv', 'staff')),
  -- Satu orang satu divisi; Manajer, SPV, dan Staf wajib berdivisi, Direksi, Admin, dan akun layanan tidak.
  ADD CONSTRAINT users_division_by_role CHECK ((role IN ('direksi', 'admin') OR is_service) = (division_id IS NULL)),
  ADD CONSTRAINT users_access_staff_only CHECK (role = 'staff' OR NOT (can_manage_timeline OR can_manage_notes)),
  ADD CONSTRAINT users_service_manager CHECK (NOT is_service OR role = 'manager');

COMMIT;
