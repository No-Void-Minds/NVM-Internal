-- Laporan sebelum rilis revisi 77 dan 78 (docs/direksi.md bagian R78-8). Hanya membaca, tidak ada yang diubah.
-- Jalankan di VM sebelum ./deploy/rilis.sh, dari folder repo:
--   docker exec -i -e PGOPTIONS="-c default_transaction_read_only=on" nvm-internal-postgres \
--     psql -U nvm_internal_migrator -d nvm_internal_prod < deploy/sql/laporan-r78.sql
-- Produksi masih di skema 43, jadi query tidak memakai direksi_views atau kolom revisi 77. Setiap query dijalankan
-- TestLaporanR78 di pra-deploy pada skema terbaru, jadi nama kolomnya cocok dengan keduanya.
-- Q1. Divisi direksi. Harus tepat satu baris: bernama Direksi, aktif, dengan anggota Direksi. Migrasi 000045 berhenti
-- bila jumlahnya bukan satu.
SELECT d.id, d.name, d.is_active,
  (SELECT count(*) FROM users u WHERE u.division_id = d.id AND u.role = 'direksi' AND u.deleted_at IS NULL) AS direksi,
  (SELECT count(*) FROM users u WHERE u.division_id = d.id AND u.role = 'direksi' AND u.is_active
     AND u.deleted_at IS NULL) AS direksi_aktif
FROM divisions d WHERE d.is_direksi AND d.deleted_at IS NULL;
-- Q2. Nama Creative Marketing yang sudah dipakai divisi lain. Harus kosong; bila ada, migrasi berhenti. Ganti namanya
-- dulu lewat Pengaturan.
SELECT id, name, is_active FROM divisions WHERE lower(raw_name) = 'creative marketing' AND deleted_at IS NULL;
-- Q3. Divisi biasa aktif yang masuk daftar lihat Creative Marketing saat migrasi. Divisi baru sesudah rilis tidak
-- otomatis masuk.
SELECT id, name FROM divisions WHERE NOT is_direksi AND is_active AND deleted_at IS NULL ORDER BY name;
-- Q4. Akun dengan peran di luar daftar yang dikenal, dan akun Direksi di luar divisi direksi. Harus kosong.
SELECT u.id, u.username, u.role, d.name AS divisi
FROM users u LEFT JOIN divisions d ON d.id = u.division_id
WHERE u.role NOT IN ('direksi', 'admin', 'manager', 'spv', 'staff')
   OR (u.role = 'direksi' AND NOT coalesce(d.is_direksi, false))
ORDER BY u.id;
-- Q5. Divisi biasa nonaktif atau sudah dihapus yang tidak masuk daftar lihat. Sesudah rilis Direksi tidak lagi
-- melihat Task, Arsip, dan Timeline divisi ini; bila masih perlu, Direksi atau Admin menambahkannya setelah
-- divisinya diaktifkan.
SELECT d.id, d.name, d.is_active, d.deleted_at IS NOT NULL AS dihapus,
  (SELECT count(*) FROM tasks t WHERE t.division_id = d.id AND NOT t.is_deleted) AS task
FROM divisions d WHERE NOT d.is_direksi AND (NOT d.is_active OR d.deleted_at IS NOT NULL)
ORDER BY d.id;
-- Q6. Task belum Completed di divisi direksi yang PIC utamanya bukan Manajer di divisi biasa aktif. Sesudah rilis
-- PIC task Direksi hanya Manajer dari divisi di daftar lihat; task ini tetap jalan, dan PIC barunya nanti harus
-- Manajer dari divisi di daftar itu.
SELECT t.id, t.title, t.status, p.name AS pic, p.role, d.name AS divisi_pic, d.is_active AS divisi_aktif
FROM tasks t
JOIN divisions dt ON dt.id = t.division_id AND dt.is_direksi
JOIN task_assignees a ON a.task_id = t.id
JOIN users p ON p.id = a.user_id
LEFT JOIN divisions d ON d.id = p.division_id
WHERE NOT t.is_deleted AND t.status <> 'completed'
  AND (p.role <> 'manager' OR d.id IS NULL OR d.is_direksi OR NOT d.is_active OR d.deleted_at IS NOT NULL)
ORDER BY t.id;
-- Q7. Jadwal Seluruh divisi yang belum lewat. Sesudah rilis hanya sampai ke divisi di daftar lihat, jadi jumlah
-- penerimanya sama dengan jumlah baris Q3.
SELECT e.id, e.title, e.start_date, e.end_date, d.name AS dari,
  (SELECT count(*) FROM divisions x WHERE NOT x.is_direksi AND x.is_active AND x.deleted_at IS NULL) AS divisi_penerima
FROM timeline_events e JOIN divisions d ON d.id = e.division_id
WHERE e.scope = 'semua' AND NOT e.is_deleted
  AND coalesce(e.end_date, e.start_date) >= (now() AT TIME ZONE 'Asia/Jakarta')::date
ORDER BY e.start_date, e.id;
