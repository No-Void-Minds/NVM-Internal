-- Kebalikan 000035. Isi setiap papan divisi (bukan hanya Commerce, supaya isi divisi lain yang dibuat sesudah O4
-- tidak ikut terhapus) kembali ke papan akar, papan divisi dan kartunya dibuang, judul akar dari cadangan.
BEGIN;

DO $$
DECLARE
  root uuid;
BEGIN
  SELECT id INTO root FROM wb_boards WHERE is_root;
  IF root IS NOT NULL THEN
    UPDATE wb_cards SET board_id = root WHERE board_id IN (SELECT id FROM wb_boards WHERE is_division_home);
    UPDATE wb_connectors SET board_id = root WHERE board_id IN (SELECT id FROM wb_boards WHERE is_division_home);
    UPDATE wb_files SET board_id = root WHERE board_id IN (SELECT id FROM wb_boards WHERE is_division_home);
    UPDATE wb_activity SET board_id = root WHERE board_id IN (SELECT id FROM wb_boards WHERE is_division_home);
    UPDATE wb_boards SET parent_id = root WHERE parent_id IN (SELECT id FROM wb_boards WHERE is_division_home);
    -- Kartu papan divisi di akar ikut terhapus lewat ref_board_id ON DELETE CASCADE.
    DELETE FROM wb_boards WHERE is_division_home;
    UPDATE wb_boards b SET title = k.old, version = b.version + 1
    FROM org_migration_backup k
    WHERE k.tbl = 'wb_boards' AND k.col = 'title' AND k.row_id = b.id::text;
    UPDATE wb_boards SET seq = seq + 1 WHERE id = root;
    UPDATE wb_boards SET resync_seq = seq WHERE id = root;
  END IF;
  DELETE FROM org_migration_backup WHERE tbl = 'wb_boards' AND col = 'title';
END
$$;

DROP INDEX wb_boards_division_idx;
DROP INDEX wb_boards_one_home;
ALTER TABLE wb_boards DROP CONSTRAINT wb_boards_root_shared;
ALTER TABLE wb_boards DROP CONSTRAINT wb_boards_home_shape;
ALTER TABLE wb_boards DROP COLUMN is_division_home;
ALTER TABLE wb_boards DROP COLUMN division_id;

COMMIT;
