-- AntFlow schema baseline (squashed 2026-12-02 from 0001_baseline … 0018_agents_not_workers).
-- A database created by the earlier migration chain is refused at startup; recreate it.

CREATE TABLE activation_requests (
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

CREATE TABLE agent_settings (
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  scope_kind TEXT NOT NULL CHECK (scope_kind IN ('team', 'agent')),
  scope_id TEXT NOT NULL,
  provider_config_id TEXT,
  model_id TEXT,
  -- Ceiling on the effort the agent asks for, as the worker binding's pinned effort was.
  effort TEXT,
  enabled INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, scope_kind, scope_id),
  CHECK ((provider_config_id IS NULL) = (model_id IS NULL))
);

CREATE TABLE anomaly_clusters (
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
  updated_at TEXT NOT NULL, audit_run_id TEXT,
  UNIQUE(org_id, cluster_key)
);

CREATE TABLE "approval_requests" (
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

CREATE TABLE audit_events (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  actor_principal_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  outcome TEXT NOT NULL,
  correlation_id TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  occurred_at TEXT NOT NULL
);

CREATE TABLE audit_runs (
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
  completed_at TEXT,
  model_id TEXT,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_usd REAL
, system_id TEXT, campaign_id TEXT);

CREATE TABLE auth_sessions (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  principal_id TEXT NOT NULL REFERENCES human_principals(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  auth_source TEXT NOT NULL,
  user_agent TEXT,
  ip_address TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  last_seen_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE bench_runs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  bad_caught INTEGER NOT NULL DEFAULT 0,
  bad_total INTEGER NOT NULL DEFAULT 0,
  false_rejects INTEGER NOT NULL DEFAULT 0,
  good_total INTEGER NOT NULL DEFAULT 0,
  baseline_bad_caught INTEGER NOT NULL DEFAULT 0,
  result_json TEXT NOT NULL DEFAULT '{}',
  started_at TEXT NOT NULL,
  completed_at TEXT NOT NULL
);

CREATE TABLE business_invariants (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  statement TEXT NOT NULL,
  declared_by TEXT NOT NULL,
  frozen_check_json TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE "campaign_agent_runs" (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL,
  parent_run_id TEXT REFERENCES "campaign_agent_runs"(id),
  agent TEXT NOT NULL,
  team TEXT NOT NULL,
  model_id TEXT NOT NULL,
  effort TEXT,
  playbook_id TEXT,
  steps INTEGER NOT NULL DEFAULT 0,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_usd REAL,
  stop_reason TEXT,
  summary TEXT,
  started_at TEXT NOT NULL,
  -- NULL while the run is still open.
  finished_at TEXT
);

CREATE TABLE campaign_events (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  author_agent TEXT NOT NULL,
  kind TEXT NOT NULL,
  related_playbook_id TEXT,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE campaigns (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  accountable_human_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  playbook_runs_json TEXT NOT NULL DEFAULT '[]',
  budget_steps_used INTEGER NOT NULL DEFAULT 0,
  budget_steps_max INTEGER NOT NULL DEFAULT 400,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  closed_at TEXT
, system_id TEXT, members_json TEXT NOT NULL DEFAULT '[]', control TEXT NOT NULL DEFAULT 'run', stopped_agents_json TEXT NOT NULL DEFAULT '[]');

CREATE TABLE canvas_graphs (
  org_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  nodes_json TEXT NOT NULL,
  edges_json TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE containment_actions (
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
  updated_at TEXT NOT NULL,
  lifecycle_json TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE cost_records (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  incident_id TEXT NOT NULL REFERENCES security_incidents(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  model_id TEXT NOT NULL,
  input_tokens INTEGER NOT NULL DEFAULT 0,
  output_tokens INTEGER NOT NULL DEFAULT 0,
  estimated_usd REAL NOT NULL DEFAULT 0,
  sandbox_runs INTEGER NOT NULL DEFAULT 0,
  sandbox_ms INTEGER NOT NULL DEFAULT 0,
  recorded_at TEXT NOT NULL
);

CREATE TABLE detection_rules (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  incident_id TEXT NOT NULL REFERENCES security_incidents(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  rule_json TEXT NOT NULL,
  hits INTEGER NOT NULL DEFAULT 0,
  last_hit_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE engagement_rounds (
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

CREATE TABLE finding_feedback (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  incident_id TEXT NOT NULL,
  verdict TEXT NOT NULL,
  note TEXT,
  duplicate_of_incident_id TEXT,
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE github_install_states (
  state TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  principal_id TEXT NOT NULL REFERENCES human_principals(id) ON DELETE CASCADE,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE github_installations (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL UNIQUE REFERENCES organizations(id) ON DELETE CASCADE,
  installation_id TEXT NOT NULL,
  account_login TEXT NOT NULL,
  account_type TEXT NOT NULL,
  repository_selection TEXT NOT NULL,
  permissions_json TEXT NOT NULL,
  connected_by_principal_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE human_principals (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  display_name TEXT NOT NULL,
  roles_json TEXT NOT NULL,
  auth_source TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  initials TEXT NOT NULL DEFAULT '',
  password_salt TEXT,
  password_hash TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT
);

CREATE TABLE judge_requests (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  session_id TEXT NOT NULL REFERENCES judge_sessions(id) ON DELETE CASCADE,
  seq INTEGER NOT NULL,
  service_id TEXT NOT NULL,
  purpose TEXT NOT NULL,              -- 'poc_replay' | 'control' | 'observe'
  request_json TEXT NOT NULL,
  response_json TEXT NOT NULL,
  recorded_at TEXT NOT NULL
);

CREATE TABLE judge_sessions (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT,
  candidate_id TEXT,
  incident_id TEXT,
  finding_id TEXT,
  purpose TEXT NOT NULL,              -- 'candidate' | 'patch'
  system_id TEXT NOT NULL,
  verdict TEXT,                       -- confirmed | rejected | needs_more_evidence | fixed | not_fixed
  verdict_downgraded INTEGER NOT NULL DEFAULT 0,
  reasoning TEXT,
  cited_request_ids_json TEXT NOT NULL DEFAULT '[]',
  facts_json TEXT,
  model_id TEXT,
  transcript_json TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT
);

CREATE TABLE llm_provider_configs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  principal_id TEXT NOT NULL REFERENCES human_principals(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  provider TEXT NOT NULL,
  base_url TEXT,
  aws_region TEXT,
  encrypted_api_key TEXT,
  api_key_hint TEXT,
  default_model TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  allowed_models_json TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE missed_bug_reports (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  reported_by TEXT NOT NULL,
  title TEXT NOT NULL,
  vuln_class TEXT NOT NULL,
  route TEXT,
  description TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE notification_outbox (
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

CREATE TABLE oauth_states (
  state TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  code_verifier TEXT NOT NULL,
  nonce TEXT NOT NULL,
  browser_binding_hash TEXT,
  client_type TEXT NOT NULL,
  desktop_callback_url TEXT,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE oauth_tickets (
  ticket_hash TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  principal_id TEXT NOT NULL REFERENCES human_principals(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  slug TEXT NOT NULL DEFAULT ''
);

CREATE TABLE playbook_versions (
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

CREATE TABLE principal_identities (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  principal_id TEXT NOT NULL REFERENCES human_principals(id) ON DELETE CASCADE,
  provider TEXT NOT NULL,
  provider_subject_id TEXT NOT NULL,
  email_at_provider TEXT NOT NULL,
  avatar_url TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(provider, provider_subject_id)
);

CREATE TABLE remediation_policies (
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
  updated_at TEXT NOT NULL,
  level2_enabled INTEGER NOT NULL DEFAULT 0,
  protected_paths_json TEXT NOT NULL DEFAULT '[]',
  canary_json TEXT
);

CREATE TABLE rollout_steps (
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

CREATE TABLE rollouts (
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

CREATE TABLE "runtime_events" (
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

CREATE TABLE security_advisories (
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

CREATE TABLE security_findings (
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
  updated_at TEXT NOT NULL, system_id TEXT, entry_service_id TEXT, entry_exposure TEXT, fix_target_id TEXT,
  UNIQUE(incident_id, finding_key)
);

CREATE TABLE "security_incidents" (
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

CREATE TABLE security_targets (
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
  updated_at TEXT NOT NULL, audit_schedule TEXT NOT NULL DEFAULT 'off', pipeline_yaml TEXT, encrypted_env_text TEXT, env_keys_json TEXT NOT NULL DEFAULT '[]', encrypted_system_env_text TEXT, system_env_keys_json TEXT NOT NULL DEFAULT '[]',
  UNIQUE(org_id, target_id)
);

CREATE TABLE skill_versions (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  team TEXT NOT NULL,
  body TEXT NOT NULL,
  rationale TEXT NOT NULL,
  proposed_by_agent TEXT NOT NULL,
  trigger_kind TEXT NOT NULL,
  trigger_ref TEXT NOT NULL,
  target_id TEXT NOT NULL,
  status TEXT NOT NULL,
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL
, regression_status TEXT, regression_json TEXT, regression_completed_at TEXT);

CREATE TABLE suppression_rules (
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

CREATE TABLE system_overrides (
  org_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  overrides_json TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE target_rules_of_engagement (
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  rules_json TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (org_id, target_id)
);

CREATE TABLE threat_bulletins (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  bulletin_key TEXT NOT NULL,
  source_kind TEXT NOT NULL,
  title TEXT NOT NULL,
  severity TEXT NOT NULL,
  cwe_id TEXT NOT NULL DEFAULT 'CWE-284',
  source_url TEXT,
  raw_summary TEXT NOT NULL,
  pattern_card_json TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'new',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(org_id, bulletin_key)
);

CREATE TABLE threat_hunt_runs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  bulletin_id TEXT NOT NULL REFERENCES threat_bulletins(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  head_commit TEXT NOT NULL DEFAULT 'HEAD',
  trigger TEXT NOT NULL DEFAULT 'auto',
  prefilter_matched INTEGER NOT NULL DEFAULT 0,
  prefilter_reason TEXT NOT NULL,
  outcome TEXT NOT NULL,
  incident_id TEXT REFERENCES security_incidents(id) ON DELETE SET NULL,
  matched_files_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE TABLE traffic_events (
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
  expires_at TEXT NOT NULL,
  request_excerpt TEXT
);

CREATE TABLE trust_reports (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  incident_id TEXT NOT NULL REFERENCES security_incidents(id) ON DELETE CASCADE,
  finding_id TEXT NOT NULL REFERENCES security_findings(id) ON DELETE CASCADE,
  diff_sha256 TEXT NOT NULL,
  verdict TEXT NOT NULL,
  gates_json TEXT NOT NULL DEFAULT '[]',
  change_class TEXT,
  change_class_reasons_json TEXT NOT NULL DEFAULT '[]',
  autonomy_level INTEGER,
  autonomy_reason TEXT,
  warnings_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL,
  advisory_review_json TEXT
, judge_session_id TEXT);

CREATE TABLE vex_statements (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  advisory_id TEXT NOT NULL,
  aliases_json TEXT NOT NULL,
  package TEXT NOT NULL,
  status TEXT NOT NULL,
  evidence_json TEXT NOT NULL,
  campaign_id TEXT,
  incident_id TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  review_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE watchdog_advisory_assessments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  advisory_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  package_name TEXT NOT NULL,
  resolved_version TEXT NOT NULL,
  dependency_scope TEXT NOT NULL,
  reachability_tier TEXT NOT NULL,
  system_impact_level TEXT NOT NULL,
  system_impact_score INTEGER NOT NULL,
  disposition TEXT NOT NULL,
  incident_id TEXT REFERENCES security_incidents(id) ON DELETE SET NULL,
  matched_entrypoints_json TEXT NOT NULL DEFAULT '[]',
  has_auth_guard INTEGER NOT NULL DEFAULT 0,
  structural_signals_json TEXT NOT NULL DEFAULT '[]',
  rationale TEXT NOT NULL,
  assessed_at TEXT NOT NULL,
  UNIQUE(org_id, advisory_id, target_id)
);

CREATE TABLE watchdog_configs (
  org_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  enabled INTEGER NOT NULL DEFAULT 0,
  paused INTEGER NOT NULL DEFAULT 0,
  osv_enabled INTEGER NOT NULL DEFAULT 1,
  threat_intel_enabled INTEGER NOT NULL DEFAULT 1,
  git_sync_enabled INTEGER NOT NULL DEFAULT 0,
  interval_minutes INTEGER NOT NULL DEFAULT 15,
  min_severity TEXT NOT NULL DEFAULT 'HIGH',
  max_campaigns_per_tick INTEGER NOT NULL DEFAULT 3,
  last_tick_at TEXT,
  next_tick_at TEXT,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL
);

CREATE TABLE watchdog_poll_runs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  trigger TEXT NOT NULL,
  target_ids_json TEXT NOT NULL DEFAULT '[]',
  packages_queried INTEGER NOT NULL DEFAULT 0,
  advisories_fetched INTEGER NOT NULL DEFAULT 0,
  actionable_found INTEGER NOT NULL DEFAULT 0,
  incidents_opened INTEGER NOT NULL DEFAULT 0,
  queued_count INTEGER NOT NULL DEFAULT 0,
  filtered_dev_or_uncalled INTEGER NOT NULL DEFAULT 0,
  skipped_known INTEGER NOT NULL DEFAULT 0,
  truncated INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT NOT NULL
);

CREATE TABLE "work_artifacts" (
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

CREATE INDEX activation_requests_subject ON activation_requests (org_id, subject_kind, subject_id);

CREATE INDEX idx_anomaly_clusters_org_status ON anomaly_clusters(org_id, status, last_seen_at);

CREATE INDEX idx_approval_requests_org_incident ON approval_requests(org_id, incident_id);

CREATE INDEX idx_audit_events_org_time ON audit_events(org_id, occurred_at);

CREATE INDEX idx_audit_runs_org_target ON audit_runs(org_id, target_id, started_at);

CREATE INDEX idx_audit_runs_system ON audit_runs(org_id, system_id, status);

CREATE INDEX idx_auth_sessions_expires ON auth_sessions(expires_at);

CREATE INDEX idx_auth_sessions_org_principal ON auth_sessions(org_id, principal_id);

CREATE INDEX idx_bench_runs_org_target ON bench_runs(org_id, target_id, completed_at);

CREATE INDEX idx_business_invariants_org_target
  ON business_invariants(org_id, target_id);

CREATE INDEX idx_campaign_agent_runs_campaign ON campaign_agent_runs(org_id, campaign_id);

CREATE INDEX idx_campaign_agent_runs_open ON campaign_agent_runs(finished_at) WHERE finished_at IS NULL;

CREATE INDEX idx_campaign_agent_runs_started ON campaign_agent_runs(org_id, campaign_id, started_at);

CREATE INDEX idx_campaign_agent_runs_team ON campaign_agent_runs(org_id, team);

CREATE INDEX idx_campaign_events_campaign
  ON campaign_events(campaign_id, created_at);

CREATE INDEX idx_campaigns_org_target
  ON campaigns(org_id, target_id, created_at DESC);

CREATE INDEX idx_containment_org_incident ON containment_actions(org_id, incident_id, created_at);

CREATE INDEX idx_containment_org_target_status ON containment_actions(org_id, target_id, status);

CREATE INDEX idx_cost_records_org_incident ON cost_records(org_id, incident_id, recorded_at);

CREATE INDEX idx_detection_rules_org_target ON detection_rules(org_id, target_id, created_at);

CREATE INDEX idx_engagement_rounds_org_finding ON engagement_rounds(org_id, finding_id);

CREATE INDEX idx_finding_feedback_incident
  ON finding_feedback(org_id, incident_id, created_at);

CREATE UNIQUE INDEX idx_human_principals_email ON human_principals(email);

CREATE INDEX idx_human_principals_org ON human_principals(org_id);

CREATE INDEX idx_judge_requests_session ON judge_requests(session_id, seq);

CREATE INDEX idx_judge_sessions_candidate ON judge_sessions(org_id, candidate_id);

CREATE INDEX idx_llm_provider_configs_owner
  ON llm_provider_configs(org_id, principal_id);

CREATE INDEX idx_missed_bug_reports_target
  ON missed_bug_reports(org_id, target_id, created_at);

CREATE INDEX idx_notification_outbox_org_status ON notification_outbox(org_id, status, next_attempt_at);

CREATE INDEX idx_oauth_states_expires ON oauth_states(expires_at);

CREATE INDEX idx_oauth_tickets_expires ON oauth_tickets(expires_at);

CREATE INDEX idx_principal_identities_org_principal
  ON principal_identities(org_id, principal_id);

CREATE INDEX idx_remediation_policies_org_target ON remediation_policies(org_id, target_id, status);

CREATE INDEX idx_rollouts_org_incident ON rollouts(org_id, incident_id, started_at);

CREATE INDEX idx_runtime_events_org_incident ON runtime_events(org_id, incident_id);

CREATE INDEX idx_security_advisories_org_pkg ON security_advisories(org_id, package_name);

CREATE INDEX idx_security_findings_org_incident ON security_findings(org_id, incident_id);

CREATE INDEX idx_security_incidents_org_source ON security_incidents(org_id, source);

CREATE INDEX idx_security_incidents_org_status ON security_incidents(org_id, status);

CREATE INDEX idx_security_incidents_org_target ON security_incidents(org_id, target_id);

CREATE INDEX idx_security_targets_org ON security_targets(org_id);

CREATE INDEX idx_skill_versions_status
  ON skill_versions(org_id, status, created_at);

CREATE UNIQUE INDEX idx_skill_versions_version
  ON skill_versions(org_id, skill_id, version);

CREATE INDEX idx_threat_bulletins_org_created
  ON threat_bulletins(org_id, created_at DESC);

CREATE INDEX idx_threat_hunt_runs_dedupe
  ON threat_hunt_runs(org_id, bulletin_id, target_id, head_commit);

CREATE INDEX idx_traffic_events_expiry ON traffic_events(expires_at);

CREATE INDEX idx_traffic_events_org_target_time ON traffic_events(org_id, target_id, occurred_at);

CREATE INDEX idx_trust_reports_org_finding ON trust_reports(org_id, finding_id, created_at);

CREATE INDEX idx_trust_reports_org_incident ON trust_reports(org_id, incident_id, created_at);

CREATE UNIQUE INDEX idx_vex_statements_target_advisory
  ON vex_statements(org_id, target_id, advisory_id);

CREATE INDEX idx_watchdog_advisory_assessments_org_disp_score
  ON watchdog_advisory_assessments(org_id, disposition, system_impact_score DESC);

CREATE INDEX idx_watchdog_poll_runs_org_completed
  ON watchdog_poll_runs(org_id, completed_at DESC);

CREATE INDEX idx_work_artifacts_org_incident ON work_artifacts(org_id, incident_id);

CREATE UNIQUE INDEX uq_llm_provider_configs_org_default
  ON llm_provider_configs(org_id) WHERE is_default = 1;

CREATE UNIQUE INDEX uq_rollouts_one_active_per_target ON rollouts(org_id, target_id)
  WHERE status IN ('pending', 'starting', 'canary', 'promoted_provisional');

