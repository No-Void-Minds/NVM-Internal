-- name: InsertTaskRequest :one
INSERT INTO task_requests (task_id, kind, requested_by, reason)
VALUES (@task_id, @kind, @requested_by, @reason)
RETURNING id;

-- name: RequestResponders :many
-- Penanggap permintaan (revisi 64, docs/notifikasi.md bagian 3): pembuat bila aktif dan masih di divisi task; bila
-- tidak, pemimpin aktif divisi task (Manajer dan SPV; Direksi untuk task divisi Direksi, revisi 73); bila divisi itu
-- tanpa pemimpin, Admin aktif (jawaban c7). Akun layanan bukan pemimpin walau berperan Manajer di Commerce.
WITH t AS (SELECT division_id, requested_by FROM tasks WHERE id = @task_id::varchar),
creator AS (
  SELECT u.id FROM users u, t WHERE u.id = t.requested_by AND u.is_active AND u.division_id = t.division_id
),
leaders AS (
  SELECT u.id FROM users u, t WHERE u.division_id = t.division_id AND u.is_active AND NOT u.is_service
    AND u.role IN ('manager', 'spv', 'direksi', 'sekretaris')
)
SELECT creator.id FROM creator
UNION ALL
SELECT leaders.id FROM leaders WHERE NOT EXISTS (SELECT 1 FROM creator)
UNION ALL
SELECT u.id FROM users u
WHERE u.role = 'admin' AND u.is_active AND NOT u.is_service AND NOT EXISTS (SELECT 1 FROM creator) AND NOT EXISTS (SELECT 1 FROM leaders);

-- name: GetTaskRequestForUpdate :one
SELECT id, kind, requested_by, status FROM task_requests
WHERE id = @id AND task_id = @task_id
FOR UPDATE;

-- name: RejectTaskRequest :exec
UPDATE task_requests SET status = 'rejected', resolved_by = @resolved_by, resolve_note = @note, resolved_at = now()
WHERE id = @id;

-- name: CloseTaskRequests :many
-- Menutup permintaan terbuka di satu task sekaligus: done saat ditindaklanjuti (hapus, atau penanggap memindah
-- status), closed saat task Completed.
UPDATE task_requests SET status = @status::varchar, resolved_by = @resolved_by, resolved_at = now()
WHERE task_id = @task_id AND status = 'open' AND kind = ANY(@kinds::varchar[])
RETURNING id, kind, requested_by;

-- name: ListTaskRequests :many
SELECT r.id, r.kind, r.status, r.reason, r.resolve_note, r.created_at, r.resolved_at,
       r.requested_by, req.name AS requested_by_name, res.name AS resolved_by_name
FROM task_requests r
JOIN users req ON req.id = r.requested_by
LEFT JOIN users res ON res.id = r.resolved_by
WHERE r.task_id = @task_id
ORDER BY r.id DESC;
