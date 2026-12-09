-- Membuang notifikasi, permintaan, langganan push, dan pengaturan notifikasi. Isinya hilang; riwayat permintaan
-- tetap ada di audit_logs (aksi task_request_*), jadi riwayat task tidak berubah.
BEGIN;
DROP TABLE notification_settings;
DROP TABLE push_subscriptions;
DROP TABLE notifications;
DROP FUNCTION notifications_announce();
DROP TABLE task_requests;
COMMIT;
