-- Revisi 78 (docs/direksi.md R78-3): peran Sekretaris, divisi direksi boleh lebih dari satu, dan setiap divisi direksi
-- punya daftar divisi biasa yang boleh dilihatnya. Divisi Direksi yang ada menjadi Creative Marketing; task, jadwal,
-- papan, dan akunnya tetap di baris yang sama.
BEGIN;

ALTER TABLE users DROP CONSTRAINT users_role_known;
ALTER TABLE users ADD CONSTRAINT users_role_known
  CHECK (role IN ('direksi', 'sekretaris', 'admin', 'manager', 'spv', 'staff'));

-- Minimal satu divisi direksi aktif dijaga service (revisi 78 poin 11), karena CHECK tidak bisa menghitung baris lain.
DROP INDEX divisions_one_direksi;
ALTER TABLE divisions DROP CONSTRAINT divisions_direksi_active;

CREATE OR REPLACE FUNCTION users_direksi_division() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.role IN ('direksi', 'sekretaris')) IS DISTINCT FROM
     coalesce((SELECT is_direksi FROM divisions WHERE id = NEW.division_id), false) THEN
    RAISE EXCEPTION 'Akun Direksi dan Sekretaris harus di divisi direksi, dan divisi direksi hanya untuk keduanya.'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'users_direksi_division';
  END IF;
  RETURN NEW;
END
$$;

-- Daftar divisi biasa yang boleh dilihat setiap divisi direksi. Arah baris (direksi_id divisi direksi, division_id
-- divisi biasa) dijaga service dan diperiksa laporan-r78 Q5. Divisi hanya ditandai dihapus, jadi FK tanpa CASCADE.
CREATE TABLE direksi_views (
  direksi_id  bigint      NOT NULL REFERENCES divisions (id),
  division_id bigint      NOT NULL REFERENCES divisions (id),
  created_by  bigint      REFERENCES users (id),
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (direksi_id, division_id),
  CONSTRAINT direksi_views_not_self CHECK (direksi_id <> division_id)
);
CREATE INDEX direksi_views_division_idx ON direksi_views (division_id);

DO $$
DECLARE
  direksi bigint;
  n       int;
BEGIN
  -- Naik ulang sesudah turun: divisi direksi yang sudah dihapus kembali bertanda is_direksi.
  UPDATE divisions d SET is_direksi = true
  FROM org_migration_backup b
  WHERE b.tbl = 'divisions' AND b.col = 'r78_direksi' AND b.row_id = d.id::text;
  DELETE FROM org_migration_backup WHERE tbl = 'divisions' AND col = 'r78_direksi';

  SELECT count(*) INTO n FROM divisions WHERE is_direksi AND deleted_at IS NULL;
  -- Database test (nama berakhiran _test) dikosongkan setiap test dan bisa tanpa divisi Direksi, seperti di 000042.
  IF n = 0 AND current_database() LIKE '%\_test' THEN
    RETURN;
  END IF;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Migrasi 000045 berhenti: ditemukan % divisi Direksi yang belum dihapus, seharusnya satu.', n;
  END IF;
  SELECT id INTO direksi FROM divisions WHERE is_direksi AND deleted_at IS NULL;

  IF (SELECT lower(raw_name) FROM divisions WHERE id = direksi) = 'direksi' THEN
    IF EXISTS (SELECT 1 FROM divisions WHERE lower(raw_name) = 'creative marketing' AND deleted_at IS NULL) THEN
      RAISE EXCEPTION 'Migrasi 000045 berhenti: nama Creative Marketing sudah dipakai divisi lain. Ganti namanya lewat halaman Pengaturan dulu.';
    END IF;
    UPDATE divisions SET raw_name = 'Creative Marketing' WHERE id = direksi;
    INSERT INTO org_migration_backup (tbl, row_id, col, old) VALUES ('divisions', direksi::text, 'r78_name', 'Direksi')
    ON CONFLICT (tbl, row_id, col) DO UPDATE SET old = 'Direksi';
  END IF;

  INSERT INTO direksi_views (direksi_id, division_id)
  SELECT direksi, id FROM divisions WHERE NOT is_direksi AND is_active AND deleted_at IS NULL;

  -- Naik ulang sesudah turun: Sekretaris yang dijadikan Direksi nonaktif oleh turun 000045 dipulihkan.
  UPDATE users u SET role = 'sekretaris', is_active = (b.old = 'true')
  FROM org_migration_backup b
  WHERE b.tbl = 'users' AND b.col = 'r78_sekretaris' AND b.row_id = u.id::text AND u.role = 'direksi'
    AND u.division_id = direksi;
  DELETE FROM org_migration_backup WHERE tbl = 'users' AND col = 'r78_sekretaris';

  RAISE NOTICE 'Migrasi 000045: divisi direksi id % bernama %, melihat % divisi, % akun Sekretaris.', direksi,
    (SELECT raw_name FROM divisions WHERE id = direksi), (SELECT count(*) FROM direksi_views),
    (SELECT count(*) FROM users WHERE role = 'sekretaris');
END
$$;

COMMIT;
