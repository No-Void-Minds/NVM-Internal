-- Revisi 63 tahap O3 (docs/organisasi.md bagian 5): Timeline (launching, produksi, kehadiran) dan Important Notes
-- per divisi. Data lama masuk Commerce, apa pun divisi pembuat atau orangnya, sama dengan 000033. Hanya kolom baru
-- yang diisi, tidak ada nilai lama yang ditimpa, jadi tidak ada yang perlu disimpan di org_migration_backup.
-- Urutan Important Notes sekarang per divisi; karena semua catatan lama masuk satu divisi, position lama tetap urut.
BEGIN;

CREATE TEMP TABLE org_commerce_tl (id bigint NOT NULL) ON COMMIT DROP;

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
    RAISE EXCEPTION 'Migrasi 000034 berhenti: harus ada tepat satu divisi bernama Commerce, ditemukan %. Buat atau rapikan lewat halaman Pengaturan dulu.', n;
  END IF;
  INSERT INTO org_commerce_tl SELECT id FROM divisions WHERE lower(name) = 'commerce';
END
$$;

ALTER TABLE timeline_events ADD COLUMN division_id bigint REFERENCES divisions (id);
UPDATE timeline_events SET division_id = (SELECT id FROM org_commerce_tl);
ALTER TABLE timeline_events ALTER COLUMN division_id SET NOT NULL;
CREATE INDEX timeline_events_division_dates_idx ON timeline_events (division_id, start_date);

ALTER TABLE timeline_notes ADD COLUMN division_id bigint REFERENCES divisions (id);
UPDATE timeline_notes SET division_id = (SELECT id FROM org_commerce_tl);
ALTER TABLE timeline_notes ALTER COLUMN division_id SET NOT NULL;
CREATE INDEX timeline_notes_division_idx ON timeline_notes (division_id, position) WHERE NOT is_deleted;

COMMIT;
