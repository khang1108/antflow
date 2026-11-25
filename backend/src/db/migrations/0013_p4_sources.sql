-- P4 signal sources: on-demand/scheduled code audits (Flow B), anomaly clusters (Flow C) and
-- batch-redacted request excerpts for Hunt and Triage. Additive only.

CREATE TABLE IF NOT EXISTS audit_runs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  audit_scope TEXT NOT NULL,
  trigger TEXT NOT NULL DEFAULT 'manual',
  base_ref TEXT,
  head_commit TEXT,
  status TEXT NOT NULL DEFAULT 'running',
  hypotheses_json TEXT NOT NULL DEFAULT '[]',
  incident_ids_json TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  requested_by TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_runs_org_target ON audit_runs(org_id, target_id, started_at);

CREATE TABLE IF NOT EXISTS anomaly_clusters (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  cluster_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  event_count INTEGER NOT NULL DEFAULT 0,
  evidence_json TEXT NOT NULL DEFAULT '{}',
  triage_label TEXT,
  triage_json TEXT,
  last_triaged_at TEXT,
  incident_id TEXT REFERENCES security_incidents(id) ON DELETE SET NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(org_id, cluster_key)
);
CREATE INDEX IF NOT EXISTS idx_anomaly_clusters_org_status ON anomaly_clusters(org_id, status, last_seen_at);

ALTER TABLE traffic_events ADD COLUMN request_excerpt TEXT;
ALTER TABLE security_targets ADD COLUMN audit_schedule TEXT NOT NULL DEFAULT 'off';
