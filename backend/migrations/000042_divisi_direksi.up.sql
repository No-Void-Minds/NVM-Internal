-- Revisi 73 (docs/direksi.md bagian 4): Direksi menjadi divisi khusus, akun Direksi masuk ke sana, akun layanan
-- (cocom) tercatat di Commerce, dan jadwal Timeline punya cakupan "Direksi saja" atau "Seluruh divisi". Tidak ada
-- task, jadwal, papan, atau isi Hub yang dipindah atau dihapus. Tidak ada tabel baru, jadi grants tidak berubah.
BEGIN;

ALTER TABLE divisions ADD COLUMN is_direksi boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX divisions_one_direksi ON divisions (is_direksi) WHERE is_direksi;
-- Divisi Direksi tidak bisa dinonaktifkan atau dihapus (jawaban c11): akun Direksi selalu di sana.
ALTER TABLE divisions ADD CONSTRAINT divisions_direksi_active
  CHECK (NOT is_direksi OR (is_active AND deleted_at IS NULL));

DO $$
DECLARE
  direksi  bigint;
  commerce bigint;
  n        int;
BEGIN
  -- Naik lagi sesudah turun memakai baris yang sama, yang dicatat turun di org_migration_backup.
  SELECT row_id::bigint INTO direksi FROM org_migration_backup
  WHERE tbl = 'divisions' AND col = 'is_direksi' AND old = 'true';
  IF direksi IS NOT NULL THEN
    DELETE FROM org_migration_backup WHERE tbl = 'divisions' AND col = 'is_direksi';
    IF NOT EXISTS (SELECT 1 FROM divisions WHERE id = direksi AND deleted_at IS NULL) THEN
      RAISE EXCEPTION 'Migrasi 000042 berhenti: divisi Direksi lama (id %) sudah dihapus. Pulihkan dulu, lalu ulangi.', direksi;
    END IF;
    SELECT count(*) INTO n FROM users WHERE division_id = direksi AND role <> 'direksi';
    IF n > 0 THEN
      RAISE EXCEPTION 'Migrasi 000042 berhenti: % akun bukan Direksi ada di divisi Direksi. Pindahkan dulu lewat halaman Pengguna.', n;
    END IF;
    UPDATE divisions SET is_direksi = true, is_active = true WHERE id = direksi;
  ELSE
    SELECT count(*) INTO n FROM divisions WHERE lower(raw_name) = 'direksi' AND deleted_at IS NULL;
    IF n > 0 THEN
      RAISE EXCEPTION 'Migrasi 000042 berhenti: nama divisi Direksi sudah dipakai divisi lain. Ganti namanya lewat halaman Pengaturan dulu.';
    END IF;
    INSERT INTO divisions (raw_name, is_direksi) VALUES ('Direksi', true) RETURNING id INTO direksi;
  END IF;

  IF EXISTS (SELECT 1 FROM users WHERE is_service) THEN
    SELECT count(*) INTO n FROM divisions WHERE lower(raw_name) = 'commerce' AND deleted_at IS NULL;
    -- Database test (nama berakhiran _test) dikosongkan setiap test dan bisa tanpa Commerce, seperti di 000033.
    IF n = 0 AND current_database() LIKE '%\_test' THEN
      INSERT INTO divisions (raw_name) VALUES ('Commerce');
      n := 1;
    END IF;
    IF n <> 1 THEN
      RAISE EXCEPTION 'Migrasi 000042 berhenti: akun AI masuk divisi Commerce, tetapi ditemukan % divisi bernama Commerce. Rapikan lewat halaman Pengaturan dulu.', n;
    END IF;
    SELECT id INTO commerce FROM divisions WHERE lower(raw_name) = 'commerce' AND deleted_at IS NULL;
  END IF;

  ALTER TABLE users DROP CONSTRAINT users_division_by_role;
  UPDATE users SET division_id = direksi WHERE role = 'direksi';
  UPDATE users SET division_id = commerce WHERE is_service;
  RAISE NOTICE 'Migrasi 000042: % akun Direksi masuk divisi Direksi (id %), % akun AI masuk Commerce.',
    (SELECT count(*) FROM users WHERE role = 'direksi'), direksi, (SELECT count(*) FROM users WHERE is_service);
END
$$;

-- Admin manusia satu-satunya peran tanpa divisi.
ALTER TABLE users ADD CONSTRAINT users_division_by_role
  CHECK ((role = 'admin' AND NOT is_service) = (division_id IS NULL));

-- Peran Direksi selalu di divisi Direksi dan divisi Direksi hanya berisi Direksi. CHECK tidak bisa membaca tabel
-- divisions, jadi trigger.
CREATE FUNCTION users_direksi_division() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.role = 'direksi') IS DISTINCT FROM
     coalesce((SELECT is_direksi FROM divisions WHERE id = NEW.division_id), false) THEN
    RAISE EXCEPTION 'Akun Direksi harus di divisi Direksi, dan divisi Direksi hanya untuk akun Direksi.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'users_direksi_division';
  END IF;
  RETURN NEW;
END
$$;
CREATE TRIGGER users_direksi_division BEFORE INSERT OR UPDATE OF role, division_id ON users
  FOR EACH ROW EXECUTE FUNCTION users_direksi_division();

-- Cakupan jadwal: 'semua' tampil di Timeline setiap divisi (hanya launching dan produksi). Bahwa 'semua' hanya ada di
-- divisi Direksi dijaga service, karena CHECK tidak bisa membaca divisions.
ALTER TABLE timeline_events ADD COLUMN scope varchar(6) NOT NULL DEFAULT 'divisi'
  CONSTRAINT timeline_events_scope_known CHECK (scope IN ('divisi', 'semua'));
ALTER TABLE timeline_events ADD CONSTRAINT timeline_events_scope_kind CHECK (scope = 'divisi' OR category <> 'kehadiran');
CREATE INDEX timeline_events_semua_idx ON timeline_events (start_date) WHERE scope = 'semua' AND NOT is_deleted;

COMMIT;
