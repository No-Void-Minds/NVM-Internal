-- Kembali ke 000040: tautan pertama tiap task kembali ke tasks.deliverable_url, tautan kedua dan seterusnya hilang.
BEGIN;

UPDATE tasks t SET deliverable_url = (
  SELECT l.url FROM task_deliverable_links l WHERE l.task_id = t.id ORDER BY l.id LIMIT 1)
WHERE t.deliverable_url IS DISTINCT FROM (
  SELECT l.url FROM task_deliverable_links l WHERE l.task_id = t.id ORDER BY l.id LIMIT 1);
DROP TABLE task_deliverable_links;

COMMIT;
