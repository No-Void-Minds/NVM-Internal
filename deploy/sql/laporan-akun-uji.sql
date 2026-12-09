-- Laporan akun uji (revisi 63 tahap O5, docs/organisasi.md bagian 5). Hanya membaca: daftar akun di luar Commerce,
-- termasuk akun tanpa divisi (Direksi, Admin, akun layanan sejak O1), beserta jejak pemakaiannya, supaya Rifky bisa
-- memutuskan mana yang memang akun uji lalu menonaktifkannya lewat halaman Pengguna. Tidak ada yang diubah di sini.
-- Jalankan di VM (runbook bagian 5):
--   docker exec -i -e PGOPTIONS="-c default_transaction_read_only=on" nvm-internal-postgres \
--     psql -U nvm_internal_migrator -d nvm_internal_prod < deploy/sql/laporan-akun-uji.sql
SELECT u.id, u.username, u.name, u.role, u.is_service AS layanan, coalesce(d.name, '(tanpa divisi)') AS divisi,
       u.is_active AS aktif, u.last_login_at AS login_terakhir,
       (SELECT count(*) FROM tasks t WHERE t.requested_by = u.id AND NOT t.is_deleted) AS task_dibuat,
       (SELECT count(*) FROM task_assignees a WHERE a.user_id = u.id) AS jadi_pic,
       (SELECT count(*) FROM daily_activities x WHERE x.user_id = u.id) AS baris_aktivitas
FROM users u
LEFT JOIN divisions d ON d.id = u.division_id
WHERE d.id IS NULL OR lower(d.name) <> 'commerce'
ORDER BY d.name NULLS FIRST, u.username;

-- Divisi selain Commerce dan jumlah akun aktifnya; divisi tanpa akun aktif bisa dinonaktifkan (jawaban 10).
SELECT d.id, d.name, d.is_active AS aktif, count(u.id) FILTER (WHERE u.is_active) AS akun_aktif
FROM divisions d
LEFT JOIN users u ON u.division_id = d.id
WHERE lower(d.name) <> 'commerce'
GROUP BY d.id
ORDER BY d.name;
