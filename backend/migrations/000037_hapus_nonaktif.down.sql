-- Mengembalikan kolom name biasa. Data yang dihapus muncul lagi sebagai data nonaktif dengan tanda di namanya; nomor
-- id di nama divisi dan label menjaga indeks unik penuh tetap bisa dibuat bila namanya sudah dipakai lagi.
BEGIN;

DROP FUNCTION division_deleted(bigint);

UPDATE users SET raw_name = left(raw_name, 90) || ' (dihapus)' WHERE deleted_at IS NOT NULL;
UPDATE divisions SET raw_name = left(raw_name, 30) || ' (dihapus ' || id || ')' WHERE deleted_at IS NOT NULL;
UPDATE labels SET raw_name = left(raw_name, 30) || ' (dihapus ' || id || ')' WHERE deleted_at IS NOT NULL;

ALTER TABLE users
  DROP COLUMN name,
  DROP CONSTRAINT users_deleted_inactive,
  DROP CONSTRAINT users_deleted_pair,
  DROP COLUMN deleted_by,
  DROP COLUMN deleted_at;
ALTER TABLE users RENAME COLUMN raw_name TO name;

DROP INDEX divisions_name_lower_key;
ALTER TABLE divisions
  DROP COLUMN name,
  DROP CONSTRAINT divisions_deleted_inactive,
  DROP CONSTRAINT divisions_deleted_pair,
  DROP COLUMN deleted_by,
  DROP COLUMN deleted_at;
ALTER TABLE divisions RENAME COLUMN raw_name TO name;
CREATE UNIQUE INDEX divisions_name_lower_key ON divisions (lower(name));

DROP INDEX labels_name_lower_key;
ALTER TABLE labels
  DROP COLUMN name,
  DROP CONSTRAINT labels_deleted_inactive,
  DROP CONSTRAINT labels_deleted_pair,
  DROP COLUMN deleted_by,
  DROP COLUMN deleted_at;
ALTER TABLE labels RENAME COLUMN raw_name TO name;
CREATE UNIQUE INDEX labels_name_lower_key ON labels (lower(name));

COMMIT;
