-- Yang hilang hanya penanda akun layanan; akunnya tetap ada sebagai Manajer biasa dengan sesi 9 jam.
ALTER TABLE users
  DROP CONSTRAINT users_service_manager,
  DROP COLUMN is_service;
