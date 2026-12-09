-- Revisi 63 tahap O4 (docs/organisasi.md bagian 3 dan 5): Whiteboard dengan Hub NVM dan papan per divisi.
-- Papan akar menjadi "Hub NVM" (judul lama ke org_migration_backup). Setiap divisi aktif, ditambah Commerce, mendapat
-- satu papan divisi di Hub. Semua isi Hub lama (kartu, papan anak, garis, berkas, termasuk yang ada di Tempat
-- sampah) pindah ke papan Commerce dengan posisi tetap, lalu seluruh subtree Commerce diberi division_id Commerce.
-- Database tanpa papan akar (test) hanya mendapat kolomnya; papan divisi dibuat service saat Hub pertama dibuka.
BEGIN;

CREATE TEMP TABLE org_commerce_wb (id bigint NOT NULL) ON COMMIT DROP;

DO $$
DECLARE
  n int;
BEGIN
  SELECT count(*) INTO n FROM divisions WHERE lower(name) = 'commerce';
  -- Pengecualian database test sama dengan 000033 (test lokal dan CI dikosongkan setiap test).
  IF n = 0 AND current_database() LIKE '%\_test' THEN
    INSERT INTO divisions (name) VALUES ('Commerce');
    n := 1;
  END IF;
  IF n <> 1 THEN
    RAISE EXCEPTION 'Migrasi 000035 berhenti: harus ada tepat satu divisi bernama Commerce, ditemukan %. Buat atau rapikan lewat halaman Pengaturan dulu.', n;
  END IF;
  INSERT INTO org_commerce_wb SELECT id FROM divisions WHERE lower(name) = 'commerce';
END
$$;

-- division_id NULL berarti papan bersama (Hub NVM dan papan yang dibuat langsung di Hub).
ALTER TABLE wb_boards ADD COLUMN division_id bigint REFERENCES divisions (id);
ALTER TABLE wb_boards ADD COLUMN is_division_home boolean NOT NULL DEFAULT false;
ALTER TABLE wb_boards ADD CONSTRAINT wb_boards_home_shape
  CHECK (NOT is_division_home OR (division_id IS NOT NULL AND NOT is_root));
ALTER TABLE wb_boards ADD CONSTRAINT wb_boards_root_shared CHECK (NOT is_root OR division_id IS NULL);
CREATE UNIQUE INDEX wb_boards_one_home ON wb_boards (division_id) WHERE is_division_home AND deleted_at IS NULL;
CREATE INDEX wb_boards_division_idx ON wb_boards (division_id) WHERE deleted_at IS NULL;

DO $$
DECLARE
  root    uuid;
  owner   bigint;
  commerce bigint := (SELECT id FROM org_commerce_wb);
  home    uuid;
  d       record;
  i       int := 0;
  s       bigint;
BEGIN
  SELECT id, created_by INTO root, owner FROM wb_boards WHERE is_root;
  IF root IS NULL THEN
    RETURN;
  END IF;

  INSERT INTO org_migration_backup (tbl, row_id, col, old)
  SELECT 'wb_boards', id::text, 'title', title FROM wb_boards WHERE id = root;
  UPDATE wb_boards SET title = 'Hub NVM', version = version + 1 WHERE id = root;

  -- Isi lama Hub ke papan Commerce: dicatat dulu supaya kartu papan divisi yang dibuat di bawah tidak ikut pindah.
  CREATE TEMP TABLE org_wb_root_cards ON COMMIT DROP AS SELECT id FROM wb_cards WHERE board_id = root;
  CREATE TEMP TABLE org_wb_root_boards ON COMMIT DROP AS SELECT id FROM wb_boards WHERE parent_id = root;

  UPDATE wb_boards SET seq = seq + 1 WHERE id = root RETURNING seq INTO s;
  FOR d IN
    SELECT id, name FROM divisions WHERE is_active OR id = commerce ORDER BY id
  LOOP
    INSERT INTO wb_boards (parent_id, title, created_by, updated_by, division_id, is_division_home)
    VALUES (root, d.name, owner, owner, d.id, true)
    RETURNING id INTO home;
    -- Kartu papan divisi berjajar di kiri atas Hub yang sudah kosong.
    INSERT INTO wb_cards (board_id, kind, ref_board_id, x, y, w, h, content, plain, seq, created_by, updated_by)
    VALUES (root, 'board', home, (i % 4) * 240, (i / 4) * 160, 200, 120, '{}', d.name, s, owner, owner);
    i := i + 1;
    IF d.id = commerce THEN
      UPDATE wb_cards SET board_id = home WHERE id IN (SELECT id FROM org_wb_root_cards);
      UPDATE wb_connectors SET board_id = home WHERE board_id = root;
      UPDATE wb_files SET board_id = home WHERE board_id = root;
      UPDATE wb_boards SET parent_id = home WHERE id IN (SELECT id FROM org_wb_root_boards);
      WITH RECURSIVE sub AS (
        SELECT home AS id
        UNION ALL
        SELECT b.id FROM wb_boards b JOIN sub ON b.parent_id = sub.id
      )
      UPDATE wb_boards SET division_id = commerce WHERE id IN (SELECT id FROM sub);
    END IF;
  END LOOP;
  -- Klien yang tersambung saat rilis memuat ulang Hub, bukan menyusulkan perubahan.
  UPDATE wb_boards SET resync_seq = seq WHERE id = root;
END
$$;

COMMIT;
