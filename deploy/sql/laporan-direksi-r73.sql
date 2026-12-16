-- Laporan sebelum rilis revisi 73 (docs/direksi.md bagian 11). Hanya membaca, tidak ada yang diubah. Jalankan di VM
-- sebelum migrasi 000042, dari folder repo:
--   docker exec -i -e PGOPTIONS="-c default_transaction_read_only=on" nvm-internal-postgres \
--     psql -U nvm_internal_migrator -d nvm_internal_prod < deploy/sql/laporan-direksi-r73.sql
-- Query hanya memakai kolom yang ada di skema 41 dan 42, dan setiap query dijalankan test TestLaporanDireksiR73 di
-- pra-deploy, jadi nama kolomnya cocok dengan skema.
-- Q1. Divisi bernama Direksi yang belum dihapus. Harus kosong; bila ada, migrasi berhenti. Ganti namanya dulu.
SELECT id, name, is_active FROM divisions WHERE lower(raw_name) = 'direksi' AND deleted_at IS NULL;
-- Q2. Divisi Commerce, tempat akun AI tercatat. Harus tepat satu baris yang belum dihapus.
SELECT id, name, is_active FROM divisions WHERE lower(raw_name) = 'commerce' AND deleted_at IS NULL;
-- Q3. Task belum Completed yang dibuat akun Direksi. Sesudah rilis Direksi hanya melihatnya; Manajer divisi itu dan
-- Admin yang mengubah.
SELECT t.id, t.title, d.name AS divisi, t.status, u.name AS pembuat,
  (SELECT string_agg(p.name, ', ' ORDER BY p.name) FROM task_assignees a JOIN users p ON p.id = a.user_id
   WHERE a.task_id = t.id) AS pic
FROM tasks t JOIN users u ON u.id = t.requested_by JOIN divisions d ON d.id = t.division_id
WHERE u.role = 'direksi' AND NOT t.is_deleted AND t.status <> 'completed'
ORDER BY t.id;
-- Q4. Jadwal Timeline launching dan produksi yang masih berjalan atau akan datang, dibuat akun Direksi. Sesudah rilis
-- tetap jadwal divisinya; bila sebenarnya untuk semua divisi, Direksi membuat ulang sebagai Seluruh divisi.
SELECT e.id, e.category, e.title, d.name AS divisi, e.start_date, e.end_date, u.name AS pembuat
FROM timeline_events e JOIN users u ON u.id = e.created_by JOIN divisions d ON d.id = e.division_id
WHERE u.role = 'direksi' AND NOT e.is_deleted AND e.category <> 'kehadiran'
  AND coalesce(e.end_date, e.start_date) >= (now() AT TIME ZONE 'Asia/Jakarta')::date
ORDER BY e.start_date, e.id;
-- Q5. Papan bersama dan kartu langsung di Hub NVM yang dibuat atau terakhir diubah akun Direksi. Sesudah rilis
-- Direksi tidak membuka Hub; Admin memindahkannya ke Papan Direksi bila masih dipakai.
SELECT 'papan' AS jenis, b.id::text, b.title AS judul, u.name AS akun, b.updated_at
FROM wb_boards b JOIN users u ON u.id IN (b.created_by, b.updated_by)
WHERE b.division_id IS NULL AND NOT b.is_root AND b.deleted_at IS NULL AND u.role = 'direksi'
UNION ALL
SELECT 'kartu ' || c.kind, c.id::text, left(c.plain, 60), u.name, c.updated_at
FROM wb_cards c JOIN wb_boards r ON r.id = c.board_id AND r.is_root
JOIN users u ON u.id IN (c.created_by, c.updated_by)
WHERE c.deleted_at IS NULL AND u.role = 'direksi'
ORDER BY 1, 5 DESC;
-- Q6. Permintaan akses dan PIC pinjaman yang masih menunggu di divisi tanpa Manajer manusia aktif. Hari ini hanya
-- Direksi yang bisa memutusnya; sesudah rilis pindah ke Admin.
SELECT 'akses' AS jenis, r.id, d.name AS divisi, u.name AS peminta, r.created_at
FROM access_requests r JOIN divisions d ON d.id = r.division_id JOIN users u ON u.id = r.requester_id
WHERE r.status = 'pending' AND NOT EXISTS (SELECT 1 FROM users m WHERE m.division_id = r.division_id
  AND m.role = 'manager' AND m.is_active AND NOT m.is_service AND m.deleted_at IS NULL)
UNION ALL
SELECT 'pinjaman', b.id, d.name, u.name, b.created_at
FROM pic_borrows b JOIN divisions d ON d.id = b.division_id JOIN users u ON u.id = b.requested_by
WHERE b.status = 'pending' AND NOT EXISTS (SELECT 1 FROM users m WHERE m.division_id = b.division_id
  AND m.role = 'manager' AND m.is_active AND NOT m.is_service AND m.deleted_at IS NULL)
ORDER BY 5;
-- Q7. Akun Direksi dan akun AI. Divisinya harus kosong sebelum rilis; migrasi mengisinya.
SELECT CASE WHEN is_service THEN 'akun AI' ELSE role END AS jenis, username, is_active,
  (deleted_at IS NOT NULL) AS dihapus, division_id
FROM users WHERE role = 'direksi' OR is_service
ORDER BY 1, username;
-- Q8. Manajer per divisi, dipisah: manajer_manusia yang dihitung semua query "Manajer divisi" (penyetuju, penerima
-- notifikasi, calon PIC task Direksi, Panggil), dan akun_layanan yang berperan manager tetapi tidak pernah
-- diperlakukan sebagai Manajer (revisi 73 keputusan 9). manajer_manusia 0 berarti penyetujunya Admin.
SELECT d.name AS divisi,
  count(u.id) FILTER (WHERE NOT u.is_service) AS manajer_manusia,
  count(u.id) FILTER (WHERE u.is_service) AS akun_layanan
FROM divisions d LEFT JOIN users u ON u.role = 'manager' AND u.is_active AND u.deleted_at IS NULL
  AND (u.division_id = d.id OR (u.is_service AND lower(d.raw_name) = 'commerce'))
WHERE d.deleted_at IS NULL
GROUP BY d.id, d.name
ORDER BY d.name;
