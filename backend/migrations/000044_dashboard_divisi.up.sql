-- Revisi 77: setiap divisi punya satu tautan Dashboard (kosong berarti belum diatur). Commerce diisi tautan NVM
-- Launcher yang dipakai tombol Dashboard sejak revisi 5, supaya perilaku Commerce tidak berubah. Validasi lengkap
-- (https, ada host, maksimal 2000) di server; CHECK ini hanya pagar terakhir. Hanya kolom baru, jadi grants tetap.
BEGIN;

ALTER TABLE divisions
  ADD COLUMN dashboard_url text NOT NULL DEFAULT ''
    CONSTRAINT divisions_dashboard_url_https
    CHECK (dashboard_url = '' OR (dashboard_url ~* '^https://[^/?#]' AND char_length(dashboard_url) <= 2000));

UPDATE divisions SET dashboard_url = 'https://dash.novoidminds.xyz'
WHERE lower(raw_name) = 'commerce' AND deleted_at IS NULL;

COMMIT;
