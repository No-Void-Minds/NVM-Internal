-- name: ListActivityPeople :many
-- Kolom tabel Aktivitas: semua Staf dan SPV aktif, ditambah akun apa pun yang punya isian di rentang itu (mis. Staf
-- yang sudah dinonaktifkan). Manajer, Direksi, dan Admin tidak punya tabel aktivitas, jadi tanpa isian mereka tidak
-- muncul. division_id (revisi 63 O2) menyaring menurut divisi orangnya saat ini; NULL berarti semua divisi.
SELECT u.id, u.name, u.role, u.avatar_id, u.is_active, (u.deleted_at IS NOT NULL)::bool AS deleted, u.division_id,
       COALESCE(d.name, '')::text AS division_name
FROM users u
LEFT JOIN divisions d ON d.id = u.division_id
WHERE (sqlc.narg(division_id)::bigint IS NULL OR u.division_id = sqlc.narg(division_id)::bigint)
  AND ((u.is_active AND u.role IN ('staff', 'spv'))
   OR EXISTS (
     SELECT 1 FROM daily_activities a
     WHERE a.user_id = u.id
       AND a.activity_date BETWEEN @from_date::date AND @to_date::date
       AND (a.activity IS NOT NULL OR a.output IS NOT NULL)
   ))
ORDER BY lower(d.name), lower(u.name);

-- name: ListDailyActivities :many
-- Semua isian di rentang tanggal, termasuk sel yang isinya sudah dikosongkan (activity dan output NULL),
-- supaya "diubah <nama>" tetap terbaca setelah Manajer menghapus isi sel.
SELECT a.user_id, a.activity_date, a.slot, a.activity, a.output, a.updated_by, ub.name AS updated_by_name,
       a.continues_previous
FROM daily_activities a
JOIN users ub ON ub.id = a.updated_by
WHERE a.activity_date BETWEEN @from_date::date AND @to_date::date
ORDER BY a.activity_date, a.slot;

-- name: GetDailyActivity :one
SELECT activity, output, continues_previous FROM daily_activities
WHERE user_id = @user_id AND activity_date = @activity_date AND slot = @slot;

-- name: UpsertDailyActivity :exec
-- Satu baris per sel: unique (user_id, activity_date, slot) membuat simpan berulang tetap satu baris.
-- Revisi 63 O2: baris baru mencatat divisi pemiliknya saat itu; baris lama tidak ikut pindah saat orangnya pindah.
INSERT INTO daily_activities (user_id, activity_date, slot, activity, output, updated_by, division_id)
VALUES (@user_id, @activity_date, @slot, @activity, @output, @updated_by,
        (SELECT u.division_id FROM users u WHERE u.id = @user_id))
ON CONFLICT (user_id, activity_date, slot) DO UPDATE
SET activity = EXCLUDED.activity, output = EXCLUDED.output, updated_by = EXCLUDED.updated_by;

-- name: LinkDailyActivity :exec
-- Revisi 33: jam ini menyambung ke jam sebelumnya. Isinya sudah dipastikan kosong oleh service, dan CHECK
-- daily_activities_chain_empty menjaga kalau tidak.
INSERT INTO daily_activities (user_id, activity_date, slot, continues_previous, updated_by, division_id)
VALUES (@user_id, @activity_date, @slot, true, @updated_by, (SELECT u.division_id FROM users u WHERE u.id = @user_id))
ON CONFLICT (user_id, activity_date, slot) DO UPDATE
SET continues_previous = true, updated_by = EXCLUDED.updated_by;

-- name: UnlinkDailyActivities :exec
-- Revisi 33: melepas satu jam beserta jam setelahnya yang tersambung ke jam itu. Barisnya dibiarkan kosong.
UPDATE daily_activities SET continues_previous = false, updated_by = @updated_by
WHERE user_id = @user_id AND activity_date = @activity_date AND slot = ANY(@slots::smallint[]);

-- name: InsertActivityAttachment :one
-- id dikembalikan sebagai teks karena langsung dipakai sebagai nama berkas di disk.
INSERT INTO activity_attachments (user_id, activity_date, slot, original_name, mime_type, size_bytes, checksum, uploaded_by)
VALUES (@user_id, @activity_date, @slot, @original_name, @mime_type, @size_bytes, @checksum, @uploaded_by)
RETURNING id::text;

-- name: ListActivityAttachments :many
-- Semua lampiran di rentang tanggal, urut dari yang paling lama diunggah, untuk diisikan ke selnya.
SELECT a.id::text AS id, a.user_id, a.activity_date, a.slot, a.original_name, a.mime_type, a.size_bytes,
       a.created_at, u.name AS uploaded_by_name, a.uploaded_by AS uploaded_by_id
FROM activity_attachments a
JOIN users u ON u.id = a.uploaded_by
WHERE a.activity_date BETWEEN @from_date::date AND @to_date::date
ORDER BY a.created_at, a.id;

-- name: CountActivityAttachments :one
SELECT count(*) FROM activity_attachments
WHERE user_id = @user_id AND activity_date = @activity_date AND slot = @slot;

-- name: GetActivityAttachment :one
-- owner_division: divisi pemilik sel saat ini, sama dengan filter divisi halaman Aktivitas (revisi 68).
SELECT a.id::text AS id, a.user_id, a.activity_date, a.slot, a.original_name, a.mime_type, a.size_bytes, a.created_at,
       u.division_id AS owner_division
FROM activity_attachments a
JOIN users u ON u.id = a.user_id
WHERE a.id = @id::uuid;

-- name: DeleteActivityAttachment :exec
DELETE FROM activity_attachments WHERE id = @id::uuid;
