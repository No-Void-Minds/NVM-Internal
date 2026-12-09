-- Revisi 64 (docs/notifikasi.md bagian 2): notifikasi lonceng, permintaan dari PIC ke pembuat task, langganan Web Push,
-- dan pengaturan notifikasi per pengguna. Hanya menambah tabel, tidak menyentuh data lama.
BEGIN;

CREATE TABLE task_requests (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  task_id      varchar(10) NOT NULL REFERENCES tasks (id),
  kind         varchar(10) NOT NULL CHECK (kind IN ('check', 'delete')),
  requested_by bigint NOT NULL REFERENCES users (id),
  reason       text NOT NULL CHECK (char_length(btrim(reason)) BETWEEN 1 AND 500),
  status       varchar(10) NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'done', 'rejected', 'closed')),
  resolved_by  bigint REFERENCES users (id),
  resolve_note text CHECK (resolve_note IS NULL OR char_length(btrim(resolve_note)) BETWEEN 1 AND 500),
  created_at   timestamptz NOT NULL DEFAULT now(),
  resolved_at  timestamptz,
  CONSTRAINT task_requests_reject_note CHECK (status <> 'rejected' OR resolve_note IS NOT NULL),
  CONSTRAINT task_requests_resolved CHECK ((status = 'open') = (resolved_at IS NULL))
);
-- Satu permintaan terbuka per jenis per task per peminta.
CREATE UNIQUE INDEX task_requests_one_open ON task_requests (task_id, kind, requested_by) WHERE status = 'open';
CREATE INDEX task_requests_task ON task_requests (task_id);

CREATE TABLE notifications (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  kind       varchar(20) NOT NULL CHECK (kind IN ('pic_task', 'pic_subtask', 'task_ready', 'task_revision',
               'task_completed', 'request_check', 'request_delete', 'request_rejected', 'request_done', 'reminder_stale')),
  -- Task tidak pernah dihapus permanen (is_deleted), jadi tanpa ON DELETE.
  task_id    varchar(10) NOT NULL REFERENCES tasks (id),
  -- Sub task dihapus permanen, notifikasinya tetap menunjuk task.
  subtask_id bigint REFERENCES task_subtasks (id) ON DELETE SET NULL,
  request_id bigint REFERENCES task_requests (id),
  actor_id   bigint REFERENCES users (id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at    timestamptz
);
CREATE INDEX notifications_user ON notifications (user_id, id DESC);
CREATE INDEX notifications_unread ON notifications (user_id) WHERE read_at IS NULL;
CREATE INDEX notifications_created ON notifications (created_at);
-- Pengingat paling banyak satu per orang per task per hari kantor, jadi job yang jalan dua kali tidak menggandakan.
CREATE UNIQUE INDEX notifications_reminder_daily ON notifications
  (user_id, task_id, ((created_at AT TIME ZONE 'Asia/Jakarta')::date)) WHERE kind = 'reminder_stale';

-- Server mendengarkan kanal ini untuk lonceng realtime dan Web Push. pg_notify dari dalam transaksi baru terkirim
-- saat commit, jadi rollback tidak pernah menghasilkan notifikasi realtime.
CREATE FUNCTION notifications_announce() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_notify('notifications', NEW.user_id::text || ' ' || NEW.id::text);
  RETURN NULL;
END;
$$;
CREATE TRIGGER notifications_announce AFTER INSERT ON notifications
  FOR EACH ROW EXECUTE FUNCTION notifications_announce();

CREATE TABLE push_subscriptions (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id      bigint NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  endpoint     text NOT NULL UNIQUE CHECK (endpoint LIKE 'https://%' AND char_length(endpoint) <= 1000),
  p256dh       text NOT NULL CHECK (char_length(p256dh) <= 200),
  auth         text NOT NULL CHECK (char_length(auth) <= 100),
  device_label varchar(60) NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_subscriptions_user ON push_subscriptions (user_id);

CREATE TABLE notification_settings (
  user_id          bigint PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
  push_muted_kinds text[] NOT NULL DEFAULT '{}',
  reminder_enabled boolean NOT NULL DEFAULT true,
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER notification_settings_set_updated_at BEFORE UPDATE ON notification_settings
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

COMMIT;
