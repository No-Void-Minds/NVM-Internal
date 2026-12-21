-- Kembali ke 000042: tautan pertama tiap sub task kembali ke task_subtasks.deliverable_url, tautan kedua dan
-- seterusnya hilang.
BEGIN;

UPDATE task_subtasks s SET deliverable_url = coalesce((
  SELECT l.url FROM subtask_result_links l WHERE l.subtask_id = s.id ORDER BY l.id LIMIT 1), '')
WHERE s.deliverable_url IS DISTINCT FROM coalesce((
  SELECT l.url FROM subtask_result_links l WHERE l.subtask_id = s.id ORDER BY l.id LIMIT 1), '');
DROP TABLE subtask_result_links;

COMMIT;
