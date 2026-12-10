-- Revisi 66 (docs/hapus.md): akun, divisi, dan label nonaktif bisa dihapus. Hapus selalu berupa penanda deleted_at,
-- baris tidak pernah dibuang, jadi grants tidak berubah. Nama yang diisi pindah ke raw_name; name menjadi kolom
-- turunan yang menambah " (dihapus)", supaya semua join riwayat (task, komentar, Aktivitas, Whiteboard, audit, lonceng)
-- menampilkan tanda itu tanpa query bacanya diubah.
BEGIN;

ALTER TABLE users RENAME COLUMN name TO raw_name;
ALTER TABLE users
  ADD COLUMN deleted_at timestamptz,
  ADD COLUMN deleted_by bigint REFERENCES users (id),
  ADD CONSTRAINT users_deleted_pair CHECK ((deleted_at IS NULL) = (deleted_by IS NULL)),
  -- Yang dihapus pasti nonaktif, jadi pemeriksaan login dan sesi yang menolak akun nonaktif juga menolaknya.
  ADD CONSTRAINT users_deleted_inactive CHECK (deleted_at IS NULL OR NOT is_active),
  ADD COLUMN name text NOT NULL GENERATED ALWAYS AS (
    CASE WHEN deleted_at IS NULL THEN raw_name::text ELSE raw_name::text || ' (dihapus)' END) STORED;
-- Username tidak dilepas saat akun dihapus (users_username_lower_key tetap untuk semua baris).

ALTER TABLE divisions RENAME COLUMN name TO raw_name;
ALTER TABLE divisions
  ADD COLUMN deleted_at timestamptz,
  ADD COLUMN deleted_by bigint REFERENCES users (id),
  ADD CONSTRAINT divisions_deleted_pair CHECK ((deleted_at IS NULL) = (deleted_by IS NULL)),
  ADD CONSTRAINT divisions_deleted_inactive CHECK (deleted_at IS NULL OR NOT is_active),
  ADD COLUMN name text NOT NULL GENERATED ALWAYS AS (
    CASE WHEN deleted_at IS NULL THEN raw_name::text ELSE raw_name::text || ' (dihapus)' END) STORED;
-- Nama divisi dan label yang dihapus boleh dipakai lagi; di riwayat yang lama tampil dengan tanda (dihapus).
DROP INDEX divisions_name_lower_key;
CREATE UNIQUE INDEX divisions_name_lower_key ON divisions (lower(raw_name)) WHERE deleted_at IS NULL;

ALTER TABLE labels RENAME COLUMN name TO raw_name;
ALTER TABLE labels
  ADD COLUMN deleted_at timestamptz,
  ADD COLUMN deleted_by bigint REFERENCES users (id),
  ADD CONSTRAINT labels_deleted_pair CHECK ((deleted_at IS NULL) = (deleted_by IS NULL)),
  ADD CONSTRAINT labels_deleted_inactive CHECK (deleted_at IS NULL OR NOT is_active),
  ADD COLUMN name text NOT NULL GENERATED ALWAYS AS (
    CASE WHEN deleted_at IS NULL THEN raw_name::text ELSE raw_name::text || ' (dihapus)' END) STORED;
DROP INDEX labels_name_lower_key;
CREATE UNIQUE INDEX labels_name_lower_key ON labels (lower(raw_name)) WHERE deleted_at IS NULL;

-- Papan divisi yang dihapus beserta sub papannya disembunyikan tanpa disentuh isinya; query papan memakai ini.
CREATE FUNCTION division_deleted(division bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM divisions WHERE id = division AND deleted_at IS NOT NULL);
$$;

COMMIT;
