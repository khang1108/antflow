-- v5.0 P1 Security Response Workforce tables (org-scoped)

CREATE TABLE IF NOT EXISTS security_targets (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  repo_ref TEXT NOT NULL,
  github_repo TEXT,
  base_branch TEXT NOT NULL DEFAULT 'main',
  owner_principal_id TEXT NOT NULL REFERENCES human_principals(id),
  manifest_json TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(org_id, target_id)
);
CREATE INDEX IF NOT EXISTS idx_security_targets_org ON security_targets(org_id);

CREATE TABLE IF NOT EXISTS security_advisories (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  advisory_id TEXT NOT NULL,
  aliases_json TEXT NOT NULL DEFAULT '[]',
  ecosystem TEXT NOT NULL,
  package_name TEXT NOT NULL,
  severity TEXT NOT NULL,
  raw_payload_json TEXT NOT NULL,
  digest_json TEXT,
  status TEXT NOT NULL DEFAULT 'received',
  received_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(org_id, advisory_id)
);
CREATE INDEX IF NOT EXISTS idx_security_advisories_org_pkg ON security_advisories(org_id, package_name);

CREATE TABLE IF NOT EXISTS security_incidents (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  source TEXT NOT NULL,
  target_id TEXT NOT NULL,
  advisory_id TEXT,
  assignment_id TEXT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES work_sessions(id) ON DELETE CASCADE,
  accountable_human_id TEXT NOT NULL,
  status TEXT NOT NULL,
  severity TEXT,
  title TEXT NOT NULL,
  containment_mode TEXT NOT NULL DEFAULT 'none',
  containment_note TEXT,
  status_reason TEXT,
  detail_json TEXT NOT NULL DEFAULT '{}',
  version INTEGER NOT NULL DEFAULT 1,
  opened_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  closed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_security_incidents_org_status ON security_incidents(org_id, status);
CREATE INDEX IF NOT EXISTS idx_security_incidents_org_target ON security_incidents(org_id, target_id);
CREATE INDEX IF NOT EXISTS idx_security_incidents_org_source ON security_incidents(org_id, source);

CREATE TABLE IF NOT EXISTS security_findings (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  incident_id TEXT NOT NULL REFERENCES security_incidents(id) ON DELETE CASCADE,
  finding_key TEXT NOT NULL,
  title TEXT NOT NULL,
  vuln_class TEXT NOT NULL,
  severity TEXT NOT NULL,
  status TEXT NOT NULL,
  branch_name TEXT,
  diff_sha256 TEXT,
  published_idempotency_key TEXT UNIQUE,
  pr_number INTEGER,
  pr_url TEXT,
  publish_mode TEXT,
  policy_id TEXT,
  approval_request_id TEXT,
  oracle_json TEXT,
  final_verification_json TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(incident_id, finding_key)
);
CREATE INDEX IF NOT EXISTS idx_security_findings_org_incident ON security_findings(org_id, incident_id);

CREATE TABLE IF NOT EXISTS engagement_rounds (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  incident_id TEXT NOT NULL REFERENCES security_incidents(id) ON DELETE CASCADE,
  finding_id TEXT NOT NULL REFERENCES security_findings(id) ON DELETE CASCADE,
  round_number INTEGER NOT NULL,
  status TEXT NOT NULL,
  remediation_plan_json TEXT,
  patch_diff_sha256 TEXT,
  phase1_passed INTEGER,
  variants_tried INTEGER NOT NULL DEFAULT 0,
  winning_variant_ids_json TEXT NOT NULL DEFAULT '[]',
  oracle_retries INTEGER NOT NULL DEFAULT 0,
  started_at TEXT NOT NULL,
  completed_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(finding_id, round_number)
);
CREATE INDEX IF NOT EXISTS idx_engagement_rounds_org_finding ON engagement_rounds(org_id, finding_id);

CREATE TABLE IF NOT EXISTS variant_results (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  incident_id TEXT NOT NULL REFERENCES security_incidents(id) ON DELETE CASCADE,
  finding_id TEXT NOT NULL REFERENCES security_findings(id) ON DELETE CASCADE,
  round_id TEXT REFERENCES engagement_rounds(id) ON DELETE CASCADE,
  variant_id TEXT NOT NULL,
  pool TEXT NOT NULL,
  won INTEGER NOT NULL DEFAULT 0,
  evidence_summary TEXT NOT NULL DEFAULT '',
  executed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_variant_results_org_finding ON variant_results(org_id, finding_id);

CREATE TABLE IF NOT EXISTS remediation_policies (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  github_repo TEXT NOT NULL,
  allowed_action TEXT NOT NULL DEFAULT 'open_draft_pr',
  branch_prefix TEXT NOT NULL DEFAULT 'antflow/fix-',
  required_checks_json TEXT NOT NULL DEFAULT '["phase1_oracle","engagement_held","held_out_variants"]',
  status TEXT NOT NULL DEFAULT 'active',
  signed_by TEXT NOT NULL,
  signed_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  revoked_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_remediation_policies_org_target ON remediation_policies(org_id, target_id, status);

CREATE TABLE IF NOT EXISTS notification_outbox (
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
  UNIQUE(org_id, incident_id, event_kind, channel_id)
);
CREATE INDEX IF NOT EXISTS idx_notification_outbox_org_status ON notification_outbox(org_id, status, next_attempt_at);
