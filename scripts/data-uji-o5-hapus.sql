-- Menghapus permanen data uji tampilan O5 dari DB dev (buatan scripts/e2e/data-uji-o5.mjs): akun "uji.o5.*", divisi
-- "UJI O5 *", dan papan divisinya di Whiteboard beserta isinya. Hanya untuk dev; jangan dijalankan di produksi.
-- Jalankan dulu `node data-uji-o5.mjs --bersihkan`. Bila ada data lain yang masih memakai akun atau divisi itu (task,
-- aktivitas, sesi login), FK menggagalkan DELETE dan seluruh transaksi batal tanpa ada yang terhapus; biarkan
-- datanya nonaktif saja.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/data-uji-o5-hapus.sql
BEGIN;
DELETE FROM wb_boards
WHERE is_division_home AND division_id IN (SELECT id FROM divisions WHERE name LIKE 'UJI O5 %');
DELETE FROM users WHERE username LIKE 'uji.o5.%';
DELETE FROM divisions WHERE name LIKE 'UJI O5 %';
COMMIT;
