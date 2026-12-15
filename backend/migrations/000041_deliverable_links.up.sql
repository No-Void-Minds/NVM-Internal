-- Revisi 72: Deliverable task bisa banyak tautan. Tautan lama dipindah jadi item pertama, tanpa ada yang dibuang.
-- Kolom tasks.deliverable_url sengaja tetap ada dan selalu berisi tautan pertama: image :sebelum yang dipakai saat
-- kembali darurat tanpa migrate down masih membacanya.
BEGIN;

CREATE TABLE task_deliverable_links (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id    varchar(10) NOT NULL REFERENCES tasks (id),
  url        text NOT NULL CHECK (url ~* '^https?://'),
  -- NULL untuk tautan hasil pindahan, karena kolom lama tidak mencatat siapa yang mengisinya.
  created_by bigint REFERENCES users (id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT task_deliverable_links_unik UNIQUE (task_id, url)
);
CREATE INDEX task_deliverable_links_url_trgm_idx ON task_deliverable_links USING gin (url gin_trgm_ops);

INSERT INTO task_deliverable_links (task_id, url)
SELECT id, deliverable_url FROM tasks WHERE btrim(coalesce(deliverable_url, '')) <> '' ORDER BY id;

COMMIT;
