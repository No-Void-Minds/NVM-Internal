-- name: ListDivisions :many
-- Divisi yang dihapus (revisi 66) tetap ikut dengan deleted: halaman Audit log menerjemahkan division_id di riwayat
-- menjadi nama. Semua pemilih dan filter di frontend membuangnya.
SELECT d.id, d.name, d.is_active, (d.deleted_at IS NOT NULL)::bool AS deleted, d.is_direksi,
       count(u.id) FILTER (WHERE u.is_active)::int AS active_users
FROM divisions d
LEFT JOIN users u ON u.division_id = d.id
GROUP BY d.id
ORDER BY d.deleted_at IS NOT NULL, d.is_active DESC, lower(d.name);

-- name: GetDivisionForUpdate :one
SELECT id, name, is_active, is_direksi, dashboard_url FROM divisions WHERE id = @id AND deleted_at IS NULL FOR UPDATE;

-- name: CountActiveDivisionUsers :one
SELECT count(*)::int FROM users WHERE division_id = @id::bigint AND is_active;

-- name: CreateDivision :one
INSERT INTO divisions (raw_name) VALUES (@name) RETURNING id;

-- name: RenameDivision :exec
UPDATE divisions SET raw_name = @name WHERE id = @id;

-- name: SetDivisionActive :exec
UPDATE divisions SET is_active = @is_active WHERE id = @id;
-- name: CountDivisionAccounts :one
-- Akun yang belum dihapus, aktif maupun nonaktif (revisi 66).
SELECT count(*)::int FROM users WHERE division_id = @id::bigint AND deleted_at IS NULL;

-- name: CountDivisionOpenTasks :one
SELECT count(*)::int FROM tasks WHERE division_id = @id::bigint AND status <> 'completed' AND NOT is_deleted;

-- name: CountDivisionRunningSeries :one
SELECT count(*)::int FROM task_series WHERE division_id = @id::bigint AND active;

-- name: MarkDivisionDeleted :exec
UPDATE divisions SET deleted_at = now(), deleted_by = @actor_id WHERE id = @id AND deleted_at IS NULL;

-- name: MarkDivisionLabelsDeleted :many
-- Label berdivisi hanya bisa dipasang di task divisinya, jadi ikut dihapus bersama divisinya (revisi 66).
UPDATE labels SET is_active = false, deleted_at = now(), deleted_by = @actor_id
WHERE division_id = @id AND deleted_at IS NULL
RETURNING id, raw_name, color;

-- name: GetDivisionName :one
SELECT name FROM divisions WHERE id = @id AND deleted_at IS NULL;

-- name: GetDivisionDashboard :one
SELECT dashboard_url FROM divisions WHERE id = @id AND deleted_at IS NULL;

-- name: SetDivisionDashboard :exec
UPDATE divisions SET dashboard_url = @url WHERE id = @id;

-- name: CreateDireksiDivision :one
-- Revisi 78 poin 2: divisi direksi baru mulai tanpa daftar lihat (poin 3).
INSERT INTO divisions (raw_name, is_direksi) VALUES (@name, true) RETURNING id;

-- name: CountOtherActiveDireksiDivisions :one
-- Revisi 78 poin 11: minimal satu divisi direksi aktif. Baris lain dikunci supaya dua penonaktifan serentak tidak
-- sama-sama lolos.
SELECT count(*)::int FROM (SELECT id FROM divisions
                           WHERE is_direksi AND is_active AND deleted_at IS NULL AND id <> @id FOR UPDATE) x;

-- name: ListDireksiDivisions :many
SELECT d.id, d.name, d.is_active,
       count(u.id) FILTER (WHERE u.is_active AND u.role = 'direksi')::int AS direksi_count,
       count(u.id) FILTER (WHERE u.is_active AND u.role = 'sekretaris')::int AS sekretaris_count
FROM divisions d
LEFT JOIN users u ON u.division_id = d.id
WHERE d.is_direksi AND d.deleted_at IS NULL
GROUP BY d.id
ORDER BY d.id;

-- name: ListDireksiViews :many
SELECT v.direksi_id, v.division_id
FROM direksi_views v
JOIN divisions d ON d.id = v.division_id
WHERE d.deleted_at IS NULL
ORDER BY v.direksi_id, v.division_id;

-- name: LockDireksiViews :many
SELECT division_id FROM direksi_views WHERE direksi_id = @id ORDER BY division_id FOR UPDATE;

-- name: CountAddableViews :one
-- Divisi yang baru dimasukkan ke daftar lihat harus divisi biasa yang aktif dan belum dihapus.
SELECT count(*)::int FROM divisions
WHERE id = ANY(@ids::bigint[]) AND is_active AND deleted_at IS NULL AND NOT is_direksi;

-- name: RemoveDireksiViews :exec
DELETE FROM direksi_views WHERE direksi_id = @id AND division_id = ANY(@ids::bigint[]);

-- name: AddDireksiViews :exec
INSERT INTO direksi_views (direksi_id, division_id, created_by)
SELECT @id, x, @actor_id FROM unnest(@ids::bigint[]) AS x
ON CONFLICT DO NOTHING;

-- name: ListDireksiMembers :many
SELECT id FROM users WHERE division_id = @id AND role IN ('direksi', 'sekretaris') AND NOT is_service;

-- name: DivisionNamesByIDs :many
-- Nama untuk audit daftar lihat (revisi 78), supaya log tetap terbaca walau divisinya nanti diganti nama.
SELECT name::text FROM divisions WHERE id = ANY(@ids::bigint[]) ORDER BY name;
