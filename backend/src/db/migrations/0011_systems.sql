-- Design §14 (2026-11-30): the unit under test is a system of one or more onboarded services that
-- call each other, and an LLM judge (arbiter-judge) rules on candidates using only traffic the
-- harness recorded in its own session.

-- §14.3: systems are derived from fleet-graph components; an org admin may split or merge them.
-- One row per org holds the whole override document (validated by contracts/system.ts).
CREATE TABLE IF NOT EXISTS system_overrides (
  org_id TEXT PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  overrides_json TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- §14.2 D2: env applied on top of `.env` only when the target runs inside a system (vaulted).
ALTER TABLE security_targets ADD COLUMN encrypted_system_env_text TEXT;
ALTER TABLE security_targets ADD COLUMN system_env_keys_json TEXT NOT NULL DEFAULT '[]';

-- §14.3: a campaign snapshots its system (members + commit SHAs) at start.
ALTER TABLE campaigns ADD COLUMN system_id TEXT;
ALTER TABLE campaigns ADD COLUMN members_json TEXT NOT NULL DEFAULT '[]';

-- §14.8: where a finding entered the system and which repo must change.
ALTER TABLE security_findings ADD COLUMN system_id TEXT;
ALTER TABLE security_findings ADD COLUMN entry_service_id TEXT;
ALTER TABLE security_findings ADD COLUMN entry_exposure TEXT;
ALTER TABLE security_findings ADD COLUMN fix_target_id TEXT;

-- Plan phase 0.1: every agent run of a campaign, written as soon as the run ends, so cost and the
-- agent tree survive a campaign that fails mid-way.
CREATE TABLE IF NOT EXISTS campaign_agent_runs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL,
  agent TEXT NOT NULL,
  worker_id TEXT NOT NULL,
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
  finished_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_campaign_agent_runs_campaign ON campaign_agent_runs(org_id, campaign_id);
CREATE INDEX IF NOT EXISTS idx_campaign_agent_runs_worker ON campaign_agent_runs(org_id, worker_id);

-- §14.7: one judge session per candidate (and per patch verification).
CREATE TABLE IF NOT EXISTS judge_sessions (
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
CREATE INDEX IF NOT EXISTS idx_judge_sessions_candidate ON judge_sessions(org_id, candidate_id);

-- §14.7: every request the judge sends, recorded by the harness (redacted). A verdict may only cite
-- ids from its own session.
CREATE TABLE IF NOT EXISTS judge_requests (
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
CREATE INDEX IF NOT EXISTS idx_judge_requests_session ON judge_requests(session_id, seq);
