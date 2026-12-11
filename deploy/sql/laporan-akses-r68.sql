-- Laporan sebelum rilis revisi 68 (docs/akses.md bagian 10). Hanya membaca, tidak ada yang diubah. Jalankan di VM:
--   docker exec -i -e PGOPTIONS="-c default_transaction_read_only=on" nvm-internal-postgres \
--     psql -U nvm_internal_migrator -d nvm_internal_prod < deploy/sql/laporan-akses-r68.sql
-- Query yang membaca pic_borrows atau access_requests tidak ada di sini, karena tabelnya baru ada sesudah migrasi.
-- Setiap query dijalankan test TestLaporanAksesR68 di pra-deploy, jadi nama kolomnya cocok dengan skema.
-- Papan bersama dan kartu langsung di Hub NVM yang akan tersembunyi dari non-Direksi.
SELECT b.id, b.title, u.name AS pembuat, b.created_at,
  (SELECT count(*) FROM wb_cards c WHERE c.board_id = b.id AND c.deleted_at IS NULL) AS kartu
FROM wb_boards b JOIN users u ON u.id = b.created_by
WHERE b.division_id IS NULL AND NOT b.is_root AND b.deleted_at IS NULL
ORDER BY b.created_at;
SELECT c.kind, count(*) FROM wb_cards c JOIN wb_boards r ON r.id = c.board_id AND r.is_root
WHERE c.deleted_at IS NULL GROUP BY 1 ORDER BY 1;
-- PIC lama beda divisi yang tetap aktif sesudah revisi 68.
SELECT count(*) AS pic_lintas FROM task_assignees a JOIN tasks t ON t.id = a.task_id JOIN users u ON u.id = a.user_id
WHERE NOT t.is_deleted AND NOT u.is_service AND u.division_id IS DISTINCT FROM t.division_id;
-- Task dan sub task aktif (belum Completed, belum dihapus) yang PIC-nya akun layanan (cocom). Revisi 68 membuat akun
-- layanan bukan PIC; penugasan lama ini tidak diubah migrasi dan perlu ditangani manusia.
SELECT t.id, t.title, t.status, d.name AS divisi, u.name AS akun_ai, 'task' AS jenis, NULL::text AS sub_task
FROM task_assignees a JOIN tasks t ON t.id = a.task_id JOIN users u ON u.id = a.user_id JOIN divisions d ON d.id = t.division_id
WHERE u.is_service AND NOT t.is_deleted AND t.status <> 'completed'
UNION ALL
SELECT t.id, t.title, t.status, d.name, u.name, 'sub task', s.title
FROM subtask_assignees a JOIN task_subtasks s ON s.id = a.subtask_id JOIN tasks t ON t.id = s.task_id
JOIN users u ON u.id = a.user_id JOIN divisions d ON d.id = t.division_id
WHERE u.is_service AND NOT t.is_deleted AND t.status <> 'completed' AND s.done_at IS NULL
ORDER BY 1;
-- Seri berulang aktif yang templatnya masih menyebut akun layanan sebagai PIC (kemunculan baru melewatinya).
SELECT s.id, s.division_id, t.title FROM task_series s
JOIN LATERAL (SELECT title FROM tasks WHERE series_id = s.id ORDER BY occurrence_date DESC LIMIT 1) t ON true
WHERE s.active AND EXISTS (SELECT 1 FROM users u WHERE u.is_service AND (
  s.template -> 'pic_ids' @> to_jsonb(u.id) OR EXISTS (SELECT 1 FROM jsonb_array_elements(s.template -> 'subtasks') x
    WHERE (x ->> 'pic_id')::bigint = u.id)));
-- Divisi aktif tanpa Manajer aktif (penyetuju jatuh ke Direksi, bagian 5).
SELECT d.id, d.name FROM divisions d WHERE d.is_active AND d.deleted_at IS NULL AND NOT EXISTS (
  SELECT 1 FROM users u WHERE u.division_id = d.id AND u.role = 'manager' AND u.is_active AND NOT u.is_service);
