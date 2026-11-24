-- P3: Autonomy Policy (extends remediation_policies), canary rollouts, containment on the
-- Shield Gateway, detection rules and PII-masked gateway traffic.

ALTER TABLE remediation_policies ADD COLUMN level2_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE remediation_policies ADD COLUMN protected_paths_json TEXT NOT NULL DEFAULT '[]';
-- NULL = the demo default canary config (contracts DEFAULT_CANARY_CONFIG).
ALTER TABLE remediation_policies ADD COLUMN canary_json TEXT;
ALTER TABLE remediation_policies ADD COLUMN confirm_window_minutes INTEGER NOT NULL DEFAULT 10;
ALTER TABLE remediation_policies ADD COLUMN containment_actions_json TEXT NOT NULL DEFAULT '[]';

CREATE TABLE IF NOT EXISTS rollouts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  incident_id TEXT NOT NULL REFERENCES security_incidents(id) ON DELETE CASCADE,
  finding_id TEXT NOT NULL REFERENCES security_findings(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  policy_id TEXT NOT NULL REFERENCES remediation_policies(id),
  commit_sha TEXT NOT NULL,
  diff_sha256 TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  current_step INTEGER,
  canary_json TEXT NOT NULL,
  rollback_reason TEXT,
  rollback_latency_ms INTEGER,
  candidate_requests_before_rollback INTEGER,
  promoted_at TEXT,
  confirm_deadline TEXT,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  started_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rollouts_org_incident ON rollouts(org_id, incident_id, started_at);
-- At most one non-terminal rollout per target (plan §1); enforced by the DB, not only by code.
CREATE UNIQUE INDEX IF NOT EXISTS uq_rollouts_one_active_per_target ON rollouts(org_id, target_id)
  WHERE status IN ('pending', 'starting', 'canary', 'promoted_provisional');

CREATE TABLE IF NOT EXISTS rollout_steps (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  rollout_id TEXT NOT NULL REFERENCES rollouts(id) ON DELETE CASCADE,
  step_index INTEGER NOT NULL,
  weight_pct INTEGER NOT NULL,
  started_at TEXT NOT NULL,
  ended_at TEXT,
  stable_metrics_json TEXT,
  candidate_metrics_json TEXT,
  invariants_passed INTEGER,
  exploit_replay_blocked INTEGER,
  verdict TEXT NOT NULL DEFAULT 'pending',
  violation TEXT,
  UNIQUE (rollout_id, step_index)
);

CREATE TABLE IF NOT EXISTS containment_actions (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  incident_id TEXT NOT NULL REFERENCES security_incidents(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  rule_json TEXT NOT NULL,
  policy_id TEXT,
  approval_request_id TEXT,
  activated_at TEXT,
  expires_at TEXT NOT NULL,
  lifted_at TEXT,
  lifted_by TEXT,
  lift_reason TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_containment_org_incident ON containment_actions(org_id, incident_id, created_at);
CREATE INDEX IF NOT EXISTS idx_containment_org_target_status ON containment_actions(org_id, target_id, status);

CREATE TABLE IF NOT EXISTS detection_rules (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  incident_id TEXT NOT NULL REFERENCES security_incidents(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  rule_json TEXT NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0,
  last_hit_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_detection_rules_org_target ON detection_rules(org_id, target_id, created_at);

-- Path is PII-masked and has no query string; rows past expires_at are purged (retention).
CREATE TABLE IF NOT EXISTS traffic_events (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  variant TEXT,
  method TEXT NOT NULL,
  path TEXT NOT NULL,
  status INTEGER NOT NULL,
  latency_ms INTEGER NOT NULL,
  blocked_by_rule_id TEXT,
  demo_actor TEXT,
  attack_succeeded INTEGER,
  occurred_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_traffic_events_org_target_time ON traffic_events(org_id, target_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_traffic_events_expiry ON traffic_events(expires_at);
