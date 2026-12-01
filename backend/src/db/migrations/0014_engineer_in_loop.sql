-- Plan phase 6 (design §10, §10.1, §13): the security engineer in the loop.

-- 6.12: an audit run names the campaign it drives as soon as the campaign exists.
ALTER TABLE audit_runs ADD COLUMN campaign_id TEXT;

-- 6.6 live steering: the runner reads this between agent steps. `run` | `paused` | `stop_requested`.
ALTER TABLE campaigns ADD COLUMN control TEXT NOT NULL DEFAULT 'run';
ALTER TABLE campaigns ADD COLUMN stopped_agents_json TEXT NOT NULL DEFAULT '[]';

-- 6.5 rules of engagement, one row per target. Fallback accounts name keys of the target's vaulted
-- env (never a credential value).
CREATE TABLE IF NOT EXISTS target_rules_of_engagement (
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  rules_json TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, target_id)
);

-- 6.7 four-eyes activation (design §10.1): playbook versions, skill versions and suppression rules.
-- Same lifecycle as an ApprovalRequest (pending -> approved | rejected | expired; approved is
-- consumed in the same step); kept apart because approval_requests is bound to a work session.
CREATE TABLE IF NOT EXISTS activation_requests (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  subject_kind TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  proposed_by TEXT NOT NULL,
  proposed_by_kind TEXT NOT NULL,
  status TEXT NOT NULL,
  decided_by TEXT,
  decision_note TEXT,
  expires_at TEXT NOT NULL,
  decided_at TEXT,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS activation_requests_subject ON activation_requests (org_id, subject_kind, subject_id);

-- 6.8 suppression rules proposed from false-positive feedback; active only after activation.
CREATE TABLE IF NOT EXISTS suppression_rules (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  vuln_class TEXT NOT NULL,
  method TEXT,
  path_pattern TEXT,
  reason TEXT NOT NULL,
  source_incident_id TEXT,
  proposed_by TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  activated_at TEXT
);

-- 6.9 DB-stored playbook versions; the shipped file is version 1.
CREATE TABLE IF NOT EXISTS playbook_versions (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  playbook_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  markdown TEXT NOT NULL,
  rationale TEXT NOT NULL,
  proposed_by TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  activated_at TEXT,
  UNIQUE (org_id, playbook_id, version)
);
