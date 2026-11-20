-- Initial schema for AntFlow Local Control Plane (SQLite)

CREATE TABLE IF NOT EXISTS organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS human_principals (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  roles_json TEXT NOT NULL,
  auth_source TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_human_principals_org ON human_principals(org_id);

CREATE TABLE IF NOT EXISTS digital_workers (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  role_title TEXT NOT NULL,
  accountable_human_id TEXT NOT NULL,
  lifecycle_state TEXT NOT NULL,
  active_jd_version_id TEXT,
  runtime_binding_ref TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_digital_workers_org ON digital_workers(org_id);

CREATE TABLE IF NOT EXISTS job_description_versions (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL REFERENCES digital_workers(id) ON DELETE CASCADE,
  version_number INTEGER NOT NULL,
  mission TEXT NOT NULL,
  responsibilities_json TEXT NOT NULL,
  permitted_outcomes_json TEXT NOT NULL,
  capabilities_json TEXT NOT NULL,
  escalation_policy TEXT NOT NULL,
  kpis_json TEXT NOT NULL,
  policy_refs_json TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(worker_id, version_number)
);
CREATE INDEX IF NOT EXISTS idx_jd_versions_org_worker ON job_description_versions(org_id, worker_id);

CREATE TABLE IF NOT EXISTS worker_capability_grants (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL REFERENCES digital_workers(id) ON DELETE CASCADE,
  resource_scope TEXT NOT NULL,
  action_scope TEXT NOT NULL,
  issuer_principal_id TEXT NOT NULL,
  policy_version TEXT NOT NULL,
  expires_at TEXT,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_capability_grants_org_worker ON worker_capability_grants(org_id, worker_id);

CREATE TABLE IF NOT EXISTS assignments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL REFERENCES digital_workers(id) ON DELETE CASCADE,
  requester_principal_id TEXT NOT NULL,
  title TEXT NOT NULL,
  goal TEXT NOT NULL,
  acceptance_criteria_json TEXT NOT NULL,
  priority TEXT NOT NULL,
  status TEXT NOT NULL,
  owner_principal_id TEXT NOT NULL,
  deadline_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assignments_org_worker ON assignments(org_id, worker_id);

CREATE TABLE IF NOT EXISTS work_sessions (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  assignment_id TEXT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL REFERENCES digital_workers(id) ON DELETE CASCADE,
  provider_adapter TEXT NOT NULL,
  runtime_session_id TEXT,
  environment_ref TEXT,
  status TEXT NOT NULL,
  event_cursor INTEGER NOT NULL DEFAULT 0,
  started_at TEXT,
  ended_at TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_work_sessions_org_assignment ON work_sessions(org_id, assignment_id);

CREATE TABLE IF NOT EXISTS runtime_events (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES work_sessions(id) ON DELETE CASCADE,
  correlation_id TEXT NOT NULL,
  sequence_number INTEGER NOT NULL,
  idempotency_key TEXT NOT NULL,
  event_type TEXT NOT NULL,
  origin TEXT NOT NULL,
  sanitized_payload_json TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  UNIQUE(session_id, sequence_number),
  UNIQUE(session_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS idx_runtime_events_org_session ON runtime_events(org_id, session_id);

CREATE TABLE IF NOT EXISTS approval_requests (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES work_sessions(id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL REFERENCES digital_workers(id) ON DELETE CASCADE,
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
CREATE INDEX IF NOT EXISTS idx_approval_requests_org_session ON approval_requests(org_id, session_id);

CREATE TABLE IF NOT EXISTS work_artifacts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  assignment_id TEXT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES work_sessions(id) ON DELETE CASCADE,
  artifact_type TEXT NOT NULL,
  uri_or_path TEXT NOT NULL,
  checksum TEXT NOT NULL,
  provenance_json TEXT NOT NULL,
  review_status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_work_artifacts_org_assignment ON work_artifacts(org_id, assignment_id);

CREATE TABLE IF NOT EXISTS evaluations (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  worker_id TEXT NOT NULL REFERENCES digital_workers(id) ON DELETE CASCADE,
  assignment_id TEXT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  criterion TEXT NOT NULL,
  outcome TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  reviewer_principal_id TEXT NOT NULL,
  measurement_version TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_evaluations_org_worker ON evaluations(org_id, worker_id);

CREATE TABLE IF NOT EXISTS audit_events (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_principal_id TEXT NOT NULL,
  worker_id TEXT,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  outcome TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_audit_events_org_time ON audit_events(org_id, occurred_at);

CREATE TABLE IF NOT EXISTS canvas_graphs (
  org_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  nodes_json TEXT NOT NULL,
  edges_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
