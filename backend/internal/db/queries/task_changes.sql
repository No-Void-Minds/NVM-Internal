-- name: GetTaskForUpdate :one
-- requested_by ikut dibaca: pembuat task boleh mengubah dan menghapus task buatannya selama masih
-- Requested (revisi 27).
SELECT id, title, description, status, urgency, division_id, requested_by, start_date, due_date, deliverable_url, version
FROM tasks
WHERE id = @id AND NOT is_deleted
FOR UPDATE;

-- name: IsTaskAssignee :one
SELECT EXISTS (SELECT 1 FROM task_assignees WHERE task_id = @task_id AND user_id = @user_id);

-- name: ListAssigneeIDs :many
-- Urutannya sama dengan ListTaskAssignees, supaya PIC pertama (penentu divisi) di baris pertama.
SELECT user_id FROM task_assignees WHERE task_id = @task_id ORDER BY assigned_at, user_id;

-- name: AddTaskAssignee :exec
-- clock_timestamp, bukan now(), supaya urutan PIC dalam satu transaksi tetap terbaca.
INSERT INTO task_assignees (task_id, user_id, assigned_by, assigned_at)
VALUES (@task_id, @user_id, @assigned_by, clock_timestamp());

-- name: RemoveTaskAssignees :exec
DELETE FROM task_assignees WHERE task_id = @task_id AND user_id = ANY(@user_ids::bigint[]);

-- name: ListTaskLabelScopes :many
SELECT tl.label_id, l.division_id
FROM task_labels tl
JOIN labels l ON l.id = tl.label_id
WHERE tl.task_id = @task_id;

-- name: DeleteTaskLabels :exec
DELETE FROM task_labels WHERE task_id = @task_id;

-- name: UpdateTaskFields :one
UPDATE tasks
SET title           = @title,
    description     = sqlc.narg(description),
    urgency         = @urgency,
    division_id     = @division_id,
    start_date      = sqlc.narg(start_date),
    due_date        = sqlc.narg(due_date),
    version         = version + 1
WHERE id = @id
RETURNING version;

-- name: ListDeliverableLinks :many
SELECT id, url FROM task_deliverable_links WHERE task_id = @task_id ORDER BY id;

-- name: AddDeliverableLink :one
INSERT INTO task_deliverable_links (task_id, url, created_by) VALUES (@task_id, @url, @created_by)
RETURNING id;

-- name: DeleteDeliverableLink :one
DELETE FROM task_deliverable_links WHERE id = @id AND task_id = @task_id RETURNING url;

-- name: SyncTaskDeliverable :one
-- Kolom lama selalu berisi tautan pertama (revisi 72), untuk image :sebelum saat kembali darurat tanpa migrate down.
UPDATE tasks SET deliverable_url = (
  SELECT l.url FROM task_deliverable_links l WHERE l.task_id = @id ORDER BY l.id LIMIT 1), version = version + 1
WHERE id = @id
RETURNING version;

-- name: BumpTaskVersion :one
UPDATE tasks SET version = version + 1 WHERE id = @id RETURNING version;

-- name: SoftDeleteTask :exec
UPDATE tasks SET is_deleted = true, version = version + 1 WHERE id = @id;