-- name: ListAuditLogs :many
-- Sasaran aksi digabung ke nama akun atau divisi supaya halaman Audit Log bisa menulis
-- "Menonaktifkan akun Staf C" tanpa query tambahan per baris.
SELECT a.id, a.occurred_at, a.action, a.entity, a.entity_id, a.old_value, a.new_value, a.ip_address,
       a.user_id AS actor_id, actor.name AS actor_name, actor.avatar_id AS actor_avatar_id,
       target_user.name AS target_user_name,
       target_division.name AS target_division_name,
       target_label.name AS target_label_name
FROM audit_logs a
LEFT JOIN users actor ON actor.id = a.user_id
LEFT JOIN users target_user ON a.entity = 'user' AND target_user.id::text = a.entity_id
LEFT JOIN divisions target_division ON a.entity = 'division' AND target_division.id::text = a.entity_id
LEFT JOIN labels target_label ON a.entity = 'label' AND target_label.id::text = a.entity_id
WHERE (sqlc.narg(from_time)::timestamptz IS NULL OR a.occurred_at >= sqlc.narg(from_time)::timestamptz)
  AND (sqlc.narg(to_time)::timestamptz IS NULL OR a.occurred_at < sqlc.narg(to_time)::timestamptz)
  AND (sqlc.narg(actor_id)::bigint IS NULL OR a.user_id = sqlc.narg(actor_id)::bigint)
  AND (cardinality(@actions::text[]) = 0 OR a.action = ANY(@actions::text[]))
  -- Revisi 73 (jawaban c5): Direksi tanpa kategori Aktivitas, supaya larangan Aktivitas tidak bocor lewat audit.
  AND NOT a.action = ANY(@exclude_actions::text[])
  -- Divisi pelaku saat ini (O5); "Tanpa divisi" juga mencakup baris tanpa pelaku (Sistem, login gagal).
  AND (sqlc.narg(division_id)::bigint IS NULL OR actor.division_id = sqlc.narg(division_id)::bigint)
  AND (NOT @no_division::boolean OR actor.division_id IS NULL)
  -- Revisi 68 (jawaban e5): Manajer hanya melihat kejadian yang pelakunya anggota divisinya atau datanya milik
  -- divisinya, termasuk permintaan akses ke atau dari divisinya.
  -- Revisi 78 (e7): Direksi dan Sekretaris memakai batas yang sama untuk divisinya, daftar lihat, dan divisi direksi lain.
  AND (NOT @scoped::boolean
       OR actor.division_id = ANY(@scope_divisions::bigint[])
       OR (a.entity = 'task' AND EXISTS (SELECT 1 FROM tasks t
             WHERE t.id = a.entity_id AND t.division_id = ANY(@scope_divisions::bigint[])))
       OR (a.entity = 'user' AND target_user.division_id = ANY(@scope_divisions::bigint[]))
       OR (a.entity = 'division' AND a.entity_id IN (SELECT x::text FROM unnest(@scope_divisions::bigint[]) x))
       OR (a.entity = 'label' AND target_label.division_id = ANY(@scope_divisions::bigint[]))
       OR (a.entity = 'timeline_event' AND EXISTS (SELECT 1 FROM timeline_events e
             WHERE e.id::text = a.entity_id AND e.division_id = ANY(@scope_divisions::bigint[])))
       OR (a.entity = 'timeline_note' AND EXISTS (SELECT 1 FROM timeline_notes n
             WHERE n.id::text = a.entity_id AND n.division_id = ANY(@scope_divisions::bigint[])))
       OR (a.entity = 'access' AND EXISTS (SELECT 1 FROM access_requests r WHERE r.id::text = a.entity_id
             AND (r.division_id = ANY(@scope_divisions::bigint[])
                  OR r.requester_division_id = ANY(@scope_divisions::bigint[])))))
ORDER BY a.occurred_at DESC, a.id DESC
LIMIT @row_limit::int OFFSET @row_offset::int;