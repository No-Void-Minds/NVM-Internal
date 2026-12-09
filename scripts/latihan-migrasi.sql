-- Snapshot untuk latihan migrasi revisi 63 dan 64 (runbook bagian 10 "Latihan migrasi dengan salinan produksi").
-- Hanya membaca. Keluarannya hanya nama tabel, jumlah baris, hash isi, dan hitungan per id: tidak ada isi baris,
-- jadi aman ditempel ke laporan walaupun database-nya salinan produksi.
--
-- Hash isi mengecualikan kolom yang memang berubah setiap kali baris di-UPDATE oleh migrasi, walaupun nilainya
-- dikembalikan: updated_at (trigger set_updated_at) di semua tabel, serta version, seq, dan resync_seq di wb_boards
-- (000035 menaikkannya supaya klien memuat ulang papan). Selain itu, isi versi 31 sebelum naik harus sama persis
-- dengan versi 31 sesudah turun.
--
-- Pakai: psql -X -At -v ON_ERROR_STOP=1 -d <db> -f scripts/latihan-migrasi.sql > snapshot-<tahap>.txt
SET default_transaction_read_only = on;

SELECT 'versi|' || version || '|dirty=' || dirty FROM schema_migrations;

SELECT format(
  'SELECT %L || ''|'' || count(*) || ''|'' || md5(coalesce(string_agg((to_jsonb(t) - %L::text[])::text, chr(10) ORDER BY (to_jsonb(t) - %L::text[])::text), '''')) FROM %I t',
  'tabel|' || tablename, x, x, tablename)
FROM pg_tables,
  LATERAL (SELECT CASE tablename WHEN 'wb_boards' THEN '{updated_at,version,seq,resync_seq}' ELSE '{updated_at}' END AS x) e
WHERE schemaname = 'public' AND tablename <> 'schema_migrations'
ORDER BY tablename
\gexec

-- Kolom yang diubah migrasi, sebagai hitungan per nilai (id, bukan nama).
SELECT 'users.role|' || role || '|' || count(*) FROM users GROUP BY role ORDER BY role;
SELECT 'users.division_id|' || coalesce(division_id::text, 'NULL') || '|' || count(*) FROM users GROUP BY division_id ORDER BY division_id;
SELECT 'tasks.division_id|' || coalesce(division_id::text, 'NULL') || '|' || count(*) FROM tasks GROUP BY division_id ORDER BY division_id;
SELECT 'wb_boards.parent_id|' || coalesce(parent_id::text, 'NULL') || '|' || count(*) FROM wb_boards GROUP BY parent_id ORDER BY parent_id;
SELECT 'wb_cards.board_id|' || board_id || '|' || count(*) FROM wb_cards GROUP BY board_id ORDER BY board_id;
SELECT 'wb_boards.root_title_md5|' || md5(title) FROM wb_boards WHERE is_root;
