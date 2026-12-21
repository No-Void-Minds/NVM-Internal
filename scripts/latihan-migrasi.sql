-- Snapshot untuk latihan migrasi revisi 63 dan 64 (runbook bagian 10 "Latihan migrasi dengan salinan produksi").
-- Hanya membaca. Keluarannya hanya nama tabel, jumlah baris, hash isi, dan hitungan per id: tidak ada isi baris,
-- jadi aman ditempel ke laporan walaupun database-nya salinan produksi.
--
-- Hash isi mengecualikan kolom yang memang berubah setiap kali baris di-UPDATE oleh migrasi, walaupun nilainya
-- dikembalikan: updated_at (trigger set_updated_at) di semua tabel, serta version, seq, dan resync_seq di wb_boards
-- (000035 menaikkannya supaya klien memuat ulang papan), serta created_at di subtask_result_links (000043 mengisinya
-- dengan now() transaksi migrasi, jadi naik pertama dan kedua pasti beda; id, subtask_id, url, dan created_by tetap
-- dibandingkan, dibuktikan TestNaikUlang000043HanyaCreatedAt), dan created_at di direksi_views (000045, alasan sama;
-- pasangan direksi_id dan division_id tetap dibandingkan). Selain itu, isi versi sebelum naik harus sama persis
-- dengan versi itu sesudah turun.
--
-- Pakai: psql -X -At -v ON_ERROR_STOP=1 -d <db> -f scripts/latihan-migrasi.sql > snapshot-<tahap>.txt
SET default_transaction_read_only = on;

SELECT 'versi|' || version || '|dirty=' || dirty FROM schema_migrations;

SELECT format(
  'SELECT %L || ''|'' || count(*) || ''|'' || md5(coalesce(string_agg((to_jsonb(t) - %L::text[])::text, chr(10) ORDER BY (to_jsonb(t) - %L::text[])::text), '''')) FROM %I t',
  'tabel|' || tablename, x, x, tablename)
FROM pg_tables,
  LATERAL (SELECT CASE tablename
    WHEN 'wb_boards' THEN '{updated_at,version,seq,resync_seq}'
    WHEN 'subtask_result_links' THEN '{updated_at,created_at}'
    WHEN 'direksi_views' THEN '{created_at}'
    ELSE '{updated_at}' END AS x) e
WHERE schemaname = 'public' AND tablename <> 'schema_migrations'
ORDER BY tablename
\gexec

-- 000043: sub task yang tautan lamanya (sesudah btrim) tidak menjadi tautan hasil pertama. Harus 0; hanya ada sesudah
-- tabelnya dibuat.
SELECT format(
  'SELECT %L || count(*) FROM task_subtasks s WHERE btrim(s.deliverable_url) <> '''' AND (SELECT l.url FROM subtask_result_links l WHERE l.subtask_id = s.id ORDER BY l.id LIMIT 1) IS DISTINCT FROM btrim(s.deliverable_url)',
  'subtask_result_links.tautan_lama_hilang|')
WHERE to_regclass('public.subtask_result_links') IS NOT NULL
\gexec

-- 000045: divisi biasa aktif yang tidak masuk daftar lihat divisi direksi. Harus 0 sesudah naik; hanya ada sesudah
-- tabelnya dibuat.
SELECT format(
  'SELECT %L || count(*) FROM divisions d WHERE NOT d.is_direksi AND d.is_active AND d.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM direksi_views v WHERE v.division_id = d.id)',
  'direksi_views.divisi_terlewat|')
WHERE to_regclass('public.direksi_views') IS NOT NULL
\gexec
SELECT 'divisions.direksi_name|' || raw_name FROM divisions WHERE is_direksi AND deleted_at IS NULL ORDER BY id;

-- Kolom yang diubah migrasi, sebagai hitungan per nilai (id, bukan nama).
SELECT 'users.role|' || role || '|' || count(*) FROM users GROUP BY role ORDER BY role;
SELECT 'users.division_id|' || coalesce(division_id::text, 'NULL') || '|' || count(*) FROM users GROUP BY division_id ORDER BY division_id;
SELECT 'tasks.division_id|' || coalesce(division_id::text, 'NULL') || '|' || count(*) FROM tasks GROUP BY division_id ORDER BY division_id;
SELECT 'wb_boards.parent_id|' || coalesce(parent_id::text, 'NULL') || '|' || count(*) FROM wb_boards GROUP BY parent_id ORDER BY parent_id;
SELECT 'wb_cards.board_id|' || board_id || '|' || count(*) FROM wb_cards GROUP BY board_id ORDER BY board_id;
SELECT 'wb_boards.root_title_md5|' || md5(title) FROM wb_boards WHERE is_root;
