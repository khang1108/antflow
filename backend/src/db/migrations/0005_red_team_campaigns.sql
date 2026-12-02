CREATE TABLE IF NOT EXISTS campaigns (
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
);

CREATE INDEX IF NOT EXISTS idx_campaigns_org_target
  ON campaigns(org_id, target_id, created_at DESC);

-- Append-only log for the campaign blackboard (§3.1): plain notes/hypotheses/probe results plus
-- the finding-candidate lifecycle (`candidate_submitted` -> `candidate_resolved`), replayed by
-- campaignBlackboard.ts rather than mutated in place.
CREATE TABLE IF NOT EXISTS campaign_events (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
  author_agent TEXT NOT NULL,
  kind TEXT NOT NULL,
  related_playbook_id TEXT,
  payload_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_campaign_events_campaign
  ON campaign_events(campaign_id, created_at);

CREATE TABLE IF NOT EXISTS business_invariants (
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

CREATE INDEX IF NOT EXISTS idx_business_invariants_org_target
  ON business_invariants(org_id, target_id);
