-- name: ListTimelineEvents :many
-- Semua event yang beririsan dengan rentang [from, to], termasuk event rentang yang mulai sebelum from atau
-- berakhir sesudah to. end_date NULL berarti satu hari. division NULL berarti semua divisi (revisi 63 O3). Jadwal
-- Seluruh divisi (scope semua, revisi 73) ikut hanya di divisi yang ada di daftar lihat divisi direksi penerbitnya
-- (revisi 78 poin 8).
SELECT e.id, e.category, e.title, e.description, e.start_date, e.end_date, e.user_id, e.absence_type,
       e.division_id, d.name AS division_name, u.name AS user_name, e.scope
FROM timeline_events e
JOIN divisions d ON d.id = e.division_id
LEFT JOIN users u ON u.id = e.user_id
WHERE NOT e.is_deleted
  AND e.start_date <= @to_date::date
  AND coalesce(e.end_date, e.start_date) >= @from_date::date
  AND (sqlc.narg(division)::bigint IS NULL OR e.division_id = sqlc.narg(division)
       OR (e.scope = 'semua' AND EXISTS (SELECT 1 FROM direksi_views v
                                         WHERE v.direksi_id = e.division_id AND v.division_id = sqlc.narg(division))))
ORDER BY e.start_date, e.category, e.id;

-- name: GetTimelineEvent :one
SELECT id, category, title, description, start_date, end_date, user_id, absence_type, division_id, scope
FROM timeline_events WHERE id = @id AND NOT is_deleted
FOR UPDATE;

-- name: InsertTimelineEvent :one
INSERT INTO timeline_events (category, title, description, start_date, end_date, user_id, absence_type,
                             division_id, scope, created_by, updated_by)
VALUES (@category, sqlc.narg(title), sqlc.narg(description), @start_date, sqlc.narg(end_date),
        sqlc.narg(user_id), sqlc.narg(absence_type), @division_id, @scope, @actor_id, @actor_id)
RETURNING id;

-- name: UpdateTimelineEvent :execrows
UPDATE timeline_events
SET category = @category, title = sqlc.narg(title), description = sqlc.narg(description),
    start_date = @start_date, end_date = sqlc.narg(end_date), user_id = sqlc.narg(user_id),
    absence_type = sqlc.narg(absence_type), division_id = @division_id, scope = @scope, updated_by = @actor_id
WHERE id = @id AND NOT is_deleted;

-- name: DeleteTimelineEvent :execrows
UPDATE timeline_events SET is_deleted = true, updated_by = @actor_id WHERE id = @id AND NOT is_deleted;

-- name: GetActiveUserName :one
SELECT name FROM users WHERE id = @id AND is_active;

-- name: GetActiveUserDivision :one
-- Kehadiran disimpan di divisi orangnya saat ditulis (revisi 63 O3).
SELECT name, division_id FROM users WHERE id = @id AND is_active;

-- name: ListTimelineNotes :many
-- division NULL berarti semua divisi, dikelompokkan per divisi karena urutan position berlaku per divisi.
SELECT n.id, n.title, n.body, n.division_id, d.name AS division_name
FROM timeline_notes n
JOIN divisions d ON d.id = n.division_id
WHERE NOT n.is_deleted
  AND (sqlc.narg(division)::bigint IS NULL OR n.division_id = sqlc.narg(division))
ORDER BY d.name, n.division_id, n.position, n.id;

-- name: GetTimelineNote :one
SELECT id, title, body, division_id FROM timeline_notes WHERE id = @id AND NOT is_deleted FOR UPDATE;

-- name: CountTimelineNotes :one
SELECT count(*) FROM timeline_notes WHERE NOT is_deleted AND division_id = @division_id;

-- name: NextTimelineNotePosition :one
SELECT coalesce(max(position) + 1, 0)::int FROM timeline_notes WHERE NOT is_deleted AND division_id = @division_id;

-- name: InsertTimelineNote :one
INSERT INTO timeline_notes (title, body, position, division_id, created_by, updated_by)
VALUES (@title, @body, @position, @division_id, @actor_id, @actor_id)
RETURNING id;

-- name: UpdateTimelineNote :execrows
UPDATE timeline_notes SET title = @title, body = @body, updated_by = @actor_id WHERE id = @id AND NOT is_deleted;

-- name: DeleteTimelineNote :execrows
UPDATE timeline_notes SET is_deleted = true, updated_by = @actor_id WHERE id = @id AND NOT is_deleted;

-- name: CountTimelineNotesIn :one
SELECT count(*) FROM timeline_notes WHERE NOT is_deleted AND division_id = @division_id AND id = ANY(@ids::bigint[]);

-- name: LockTimelineNotes :exec
-- Mengunci catatan satu divisi supaya dua pengurutan bersamaan berjalan bergiliran.
SELECT id FROM timeline_notes WHERE NOT is_deleted AND division_id = @division_id FOR UPDATE;

-- name: SetTimelineNotePosition :exec
UPDATE timeline_notes SET position = @position WHERE id = @id AND NOT is_deleted;
