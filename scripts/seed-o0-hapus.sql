-- Menghapus permanen seed sintetis revisi 80 tahap O0 (scripts/e2e/seed-o0.mjs) dari DB dev. Jangan di produksi.
-- Yang dihapus: divisi "Seed O0 *", akun "seed.o0.*", semua task, aktivitas, jadwal Timeline, papan Whiteboard, sesi,
-- notifikasi, dan baris audit milik keduanya. Hapus lewat API hanya soft delete (baris tetap ada), jadi berkas ini yang
-- membuat DB benar-benar kembali seperti sebelum seed. Nomor task T-nnnn yang sudah terpakai tidak dikembalikan.
-- Satu transaksi: bila ada rujukan yang terlewat, FK menggagalkan DELETE dan tidak ada yang terhapus.
--   psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/seed-o0-hapus.sql
BEGIN;

CREATE TEMP TABLE s_div ON COMMIT DROP AS SELECT id FROM divisions WHERE raw_name LIKE 'Seed O0 %';
CREATE TEMP TABLE s_usr ON COMMIT DROP AS SELECT id FROM users WHERE username LIKE 'seed.o0.%';
CREATE TEMP TABLE s_task ON COMMIT DROP AS SELECT id FROM tasks WHERE division_id IN (SELECT id FROM s_div);

-- Pagar: seed membuat tepat 4 divisi dan 50 akun. Angka lain berarti pola nama menangkap data yang bukan seed.
DO $$
DECLARE nd int; nu int;
BEGIN
  SELECT count(*) INTO nd FROM s_div;
  SELECT count(*) INTO nu FROM s_usr;
  IF nd > 4 OR nu > 50 THEN
    RAISE EXCEPTION 'Berhenti: % divisi dan % akun cocok dengan pola seed, seharusnya paling banyak 4 dan 50.', nd, nu;
  END IF;
  IF EXISTS (SELECT 1 FROM users WHERE division_id IN (SELECT id FROM s_div) AND id NOT IN (SELECT id FROM s_usr)) THEN
    RAISE EXCEPTION 'Berhenti: ada akun bukan seed di divisi seed. Pindahkan dulu lewat halaman Pengguna.';
  END IF;
  RAISE NOTICE 'Seed O0: % divisi, % akun, % task akan dihapus.', nd, nu, (SELECT count(*) FROM s_task);
END $$;

DELETE FROM notifications WHERE task_id IN (SELECT id FROM s_task) OR user_id IN (SELECT id FROM s_usr);
DELETE FROM task_requests
WHERE task_id IN (SELECT id FROM s_task) OR requested_by IN (SELECT id FROM s_usr) OR resolved_by IN (SELECT id FROM s_usr);
DELETE FROM pic_borrows
WHERE task_id IN (SELECT id FROM s_task) OR division_id IN (SELECT id FROM s_div) OR user_id IN (SELECT id FROM s_usr)
  OR requested_by IN (SELECT id FROM s_usr) OR decided_by IN (SELECT id FROM s_usr);
DELETE FROM task_deliverable_links WHERE task_id IN (SELECT id FROM s_task);
DELETE FROM task_attachments WHERE task_id IN (SELECT id FROM s_task);
DELETE FROM task_subtasks WHERE task_id IN (SELECT id FROM s_task);
DELETE FROM subtask_assignees WHERE user_id IN (SELECT id FROM s_usr);
DELETE FROM task_labels WHERE task_id IN (SELECT id FROM s_task);
DELETE FROM task_assignees WHERE task_id IN (SELECT id FROM s_task) OR user_id IN (SELECT id FROM s_usr);
DELETE FROM tasks WHERE id IN (SELECT id FROM s_task);
DELETE FROM task_series WHERE division_id IN (SELECT id FROM s_div) OR created_by IN (SELECT id FROM s_usr);

DELETE FROM audit_logs
WHERE user_id IN (SELECT id FROM s_usr)
   OR (entity = 'task' AND entity_id IN (SELECT id FROM s_task))
   OR (entity = 'user' AND entity_id IN (SELECT id::text FROM s_usr))
   OR (entity = 'division' AND entity_id IN (SELECT id::text FROM s_div));

DELETE FROM activity_attachments WHERE user_id IN (SELECT id FROM s_usr);
DELETE FROM daily_activities WHERE user_id IN (SELECT id FROM s_usr) OR division_id IN (SELECT id FROM s_div);
DELETE FROM user_todos WHERE user_id IN (SELECT id FROM s_usr);
DELETE FROM user_sessions WHERE user_id IN (SELECT id FROM s_usr);
DELETE FROM timeline_notes WHERE division_id IN (SELECT id FROM s_div) OR created_by IN (SELECT id FROM s_usr);
DELETE FROM timeline_events
WHERE division_id IN (SELECT id FROM s_div) OR user_id IN (SELECT id FROM s_usr) OR created_by IN (SELECT id FROM s_usr);

-- Papan divisi seed beserta papan anak, kartu, garis, dan komentarnya ikut lewat ON DELETE CASCADE.
DELETE FROM wb_comments WHERE user_id IN (SELECT id FROM s_usr);
DELETE FROM wb_activity WHERE user_id IN (SELECT id FROM s_usr);
DELETE FROM wb_connectors WHERE created_by IN (SELECT id FROM s_usr);
DELETE FROM wb_cards WHERE created_by IN (SELECT id FROM s_usr);
DELETE FROM wb_boards WHERE division_id IN (SELECT id FROM s_div) OR created_by IN (SELECT id FROM s_usr);
DELETE FROM wb_files WHERE uploaded_by IN (SELECT id FROM s_usr);

DELETE FROM access_requests
WHERE division_id IN (SELECT id FROM s_div) OR requester_division_id IN (SELECT id FROM s_div)
   OR requester_id IN (SELECT id FROM s_usr);
DELETE FROM calls WHERE division_id IN (SELECT id FROM s_div) OR caller_id IN (SELECT id FROM s_usr);
DELETE FROM direksi_views WHERE division_id IN (SELECT id FROM s_div);
DELETE FROM labels WHERE division_id IN (SELECT id FROM s_div);

DELETE FROM users WHERE id IN (SELECT id FROM s_usr);
DELETE FROM divisions WHERE id IN (SELECT id FROM s_div);

COMMIT;
