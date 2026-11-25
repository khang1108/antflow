ALTER TABLE containment_actions ADD COLUMN lifecycle_json TEXT NOT NULL DEFAULT '{}';

-- Preserve existing notifications and their delivery state; scope new reminders per action/expiry.
CREATE TABLE notification_outbox_v2 (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  incident_id TEXT NOT NULL REFERENCES security_incidents(id) ON DELETE CASCADE,
  event_kind TEXT NOT NULL,
  channel_id TEXT NOT NULL,
  channel_kind TEXT NOT NULL DEFAULT 'in_app',
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL,
  deep_link TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT,
  last_error TEXT,
  read_at TEXT,
  created_at TEXT NOT NULL,
  sent_at TEXT,
  dedupe_key TEXT NOT NULL DEFAULT '',
  UNIQUE(org_id, incident_id, event_kind, channel_id, dedupe_key)
);
INSERT INTO notification_outbox_v2 SELECT *, '' FROM notification_outbox;
DROP TABLE notification_outbox;
ALTER TABLE notification_outbox_v2 RENAME TO notification_outbox;
CREATE INDEX idx_notification_outbox_org_status ON notification_outbox(org_id, status, next_attempt_at);
