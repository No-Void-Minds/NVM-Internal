-- Revisi 76: hasil sub task bisa banyak tautan, pola yang sama dengan Deliverable task (000041). Tautan lama dipindah
-- jadi item pertama, tanpa ada yang dibuang. Kolom task_subtasks.deliverable_url tetap ada dan selalu berisi tautan
-- pertama: image :sebelum yang dipakai saat kembali darurat tanpa migrate down masih membacanya.
BEGIN;

CREATE TABLE subtask_result_links (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  subtask_id bigint NOT NULL REFERENCES task_subtasks (id) ON DELETE CASCADE,
  url        text NOT NULL CHECK (url ~* '^https?://'),
  -- NULL untuk tautan hasil pindahan, karena kolom lama tidak mencatat siapa yang mengisinya.
  created_by bigint REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT subtask_result_links_unik UNIQUE (subtask_id, url)
);
CREATE INDEX subtask_result_links_url_trgm_idx ON subtask_result_links USING gin (url gin_trgm_ops);

INSERT INTO subtask_result_links (subtask_id, url)
-- btrim: spasi di tepi tautan lama tidak boleh menggagalkan CHECK. Tautan yang bukan http(s) sengaja menggagalkan
-- migrasi (tidak dibuang diam-diam); query cek sebelum rilis ada di docs/runbook-deploy.md, rilis revisi 76.
SELECT id, btrim(deliverable_url) FROM task_subtasks WHERE btrim(deliverable_url) <> '' ORDER BY id;

COMMIT;
