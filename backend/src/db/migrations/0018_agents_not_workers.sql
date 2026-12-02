-- Agents, not workers (docs/plans/2026-12-02-agents-not-workers.md §3.5-§3.6).
-- Runs with foreign keys off and is checked with PRAGMA foreign_key_check before COMMIT (db/client.ts),
-- so rebuilding a table never cascades into its children.
--
-- The incident is the unit of work: its events, artifacts and approvals point at it directly.
-- Assignment, WorkSession, DigitalWorker, JobDescriptionVersion and CapabilityGrant are removed.

-- 1. Incidents lose assignment_id / session_id and keep their own event sequence.
CREATE TABLE security_incidents_v2 (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  target_id TEXT NOT NULL,
  advisory_id TEXT,
  accountable_human_id TEXT NOT NULL,
  status TEXT NOT NULL,
  severity TEXT,
  title TEXT NOT NULL,
  containment_mode TEXT NOT NULL DEFAULT 'none',
  containment_note TEXT,
  status_reason TEXT,
  detail_json TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1,
  -- Last runtime event sequence number of this incident (was work_sessions.event_cursor).
  event_sequence INTEGER NOT NULL DEFAULT 0,
  opened_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  closed_at TEXT
);

INSERT INTO security_incidents_v2 (
  id, org_id, source, target_id, advisory_id, accountable_human_id, status, severity, title,
  containment_mode, containment_note, status_reason, detail_json, version, event_sequence,
  opened_at, updated_at, closed_at
)
SELECT
  i.id, i.org_id, i.source, i.target_id, i.advisory_id, i.accountable_human_id, i.status, i.severity, i.title,
  i.containment_mode, i.containment_note, i.status_reason, i.detail_json, i.version,
  COALESCE((SELECT MAX(e.sequence_number) FROM runtime_events e WHERE e.session_id = i.session_id), 0),
  i.opened_at, i.updated_at, i.closed_at
FROM security_incidents i;

-- 2. Runtime events are keyed by incident. Events of a session without an incident cannot be shown
--    anywhere and are dropped.
CREATE TABLE runtime_events_v2 (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  incident_id TEXT NOT NULL REFERENCES security_incidents(id) ON DELETE CASCADE,
  correlation_id TEXT NOT NULL,
  sequence_number INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL,
  event_type TEXT NOT NULL,
  origin TEXT NOT NULL,
  sanitized_payload_json TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  UNIQUE(incident_id, sequence_number),
  UNIQUE(incident_id, idempotency_key)
);

INSERT INTO runtime_events_v2 (
  id, org_id, incident_id, correlation_id, sequence_number, idempotency_key, event_type, origin,
  sanitized_payload_json, occurred_at
)
SELECT e.id, e.org_id, i.id, e.correlation_id, e.sequence_number, e.idempotency_key, e.event_type, e.origin,
  e.sanitized_payload_json, e.occurred_at
FROM runtime_events e
JOIN security_incidents i ON i.session_id = e.session_id;

-- 3. Approvals point at the incident and record who asked for them. A legacy approval whose session
--    has no incident is kept for the record, expired if it was still pending.
CREATE TABLE approval_requests_v2 (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  incident_id TEXT REFERENCES security_incidents(id) ON DELETE CASCADE,
  -- `system:publisher`, `system:containment`, ... or `legacy:<former worker role>`.
  requested_by TEXT NOT NULL,
  action_fingerprint TEXT NOT NULL,
  subject TEXT NOT NULL,
  resource TEXT NOT NULL,
  scope TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  status TEXT NOT NULL,
  decision_by_principal_id TEXT,
  decision_reason TEXT,
  expires_at TEXT NOT NULL,
  decided_at TEXT,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

INSERT INTO approval_requests_v2 (
  id, org_id, incident_id, requested_by, action_fingerprint, subject, resource, scope, policy_version,
  status, decision_by_principal_id, decision_reason, expires_at, decided_at, consumed_at, created_at
)
SELECT
  a.id, a.org_id, i.id,
  'legacy:' || COALESCE((SELECT w.role_title FROM digital_workers w WHERE w.id = a.worker_id), 'worker'),
  a.action_fingerprint, a.subject, a.resource, a.scope, a.policy_version,
  CASE WHEN i.id IS NULL AND a.status = 'pending' THEN 'expired' ELSE a.status END,
  a.decision_by_principal_id, a.decision_reason, a.expires_at, a.decided_at, a.consumed_at, a.created_at
FROM approval_requests a
LEFT JOIN security_incidents i ON i.session_id = a.session_id;

-- 4. Work artifacts point at the incident (kept with NULL when their session had none).
CREATE TABLE work_artifacts_v2 (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  incident_id TEXT REFERENCES security_incidents(id) ON DELETE CASCADE,
  artifact_type TEXT NOT NULL,
  uri_or_path TEXT NOT NULL,
  checksum TEXT NOT NULL,
  provenance_json TEXT NOT NULL,
  review_status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

INSERT INTO work_artifacts_v2 (
  id, org_id, incident_id, artifact_type, uri_or_path, checksum, provenance_json, review_status, created_at, updated_at
)
SELECT w.id, w.org_id, i.id, w.artifact_type, w.uri_or_path, w.checksum, w.provenance_json, w.review_status, w.created_at, w.updated_at
FROM work_artifacts w
LEFT JOIN security_incidents i ON i.session_id = w.session_id;

-- 5. Swap the rebuilt tables in. Child tables keep referencing the same names.
DROP TABLE runtime_events;
DROP TABLE approval_requests;
DROP TABLE work_artifacts;
DROP TABLE security_incidents;
ALTER TABLE security_incidents_v2 RENAME TO security_incidents;
ALTER TABLE runtime_events_v2 RENAME TO runtime_events;
ALTER TABLE approval_requests_v2 RENAME TO approval_requests;
ALTER TABLE work_artifacts_v2 RENAME TO work_artifacts;

CREATE INDEX idx_security_incidents_org_status ON security_incidents(org_id, status);
CREATE INDEX idx_security_incidents_org_target ON security_incidents(org_id, target_id);
CREATE INDEX idx_security_incidents_org_source ON security_incidents(org_id, source);
CREATE INDEX idx_runtime_events_org_incident ON runtime_events(org_id, incident_id);
CREATE INDEX idx_approval_requests_org_incident ON approval_requests(org_id, incident_id);
CREATE INDEX idx_work_artifacts_org_incident ON work_artifacts(org_id, incident_id);

-- 6. Audit events: the actor is a human principal, `agent:<name>` or `system:<job>`; no worker column.
ALTER TABLE audit_events DROP COLUMN worker_id;

-- 7. Agent runs record the agent's team instead of a worker id.
DROP INDEX IF EXISTS idx_campaign_agent_runs_worker;
ALTER TABLE campaign_agent_runs RENAME COLUMN worker_id TO team;
UPDATE campaign_agent_runs SET team = CASE
  WHEN agent IN ('arbiter-judge', 'gatekeeper-reviewer') THEN 'arbiter'
  WHEN agent IN ('advisory-analyst', 'threat-intel-digest', 'anomaly-triage') THEN 'intel'
  WHEN agent IN ('root-cause-analyst', 'patch-author', 'regression-writer', 'patch-strategy-improver', 'containment-reviewer') THEN 'blue'
  ELSE 'red'
END;
CREATE INDEX idx_campaign_agent_runs_team ON campaign_agent_runs(org_id, team);

-- 8. The worker model is gone (0017 already copied model picks and suspensions to agent_settings).
DROP TABLE IF EXISTS adversary_variants;
DROP TABLE work_sessions;
DROP TABLE assignments;
DROP TABLE worker_capability_grants;
DROP TABLE job_description_versions;
DROP TABLE digital_workers;
