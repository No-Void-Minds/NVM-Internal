-- Revisi 60: akun layanan (agen AI cocom). Penanda di users, bukan peran baru: akun layanan berperan Manajer,
-- jadi semua aturan task dan pengelolaan tetap satu; kode menambah rute khusus Admin dan sesi tanpa umur mutlak.
-- Kolom di tabel users yang sudah diberi SELECT, INSERT, UPDATE per tabel, jadi deploy/sql/10-grants.sql tidak perlu
-- dijalankan ulang. CHECK menjaga akun layanan tetap Manajer walau kode lupa.
ALTER TABLE users
  ADD COLUMN is_service boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT users_service_manager CHECK (NOT is_service OR role = 'manager');
