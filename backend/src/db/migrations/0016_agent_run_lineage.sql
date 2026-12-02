-- PR #38 follow-up (docs/plans/2026-12-02-pr38-followup.md §3.1): agent runs are written when they
-- start and closed when they end, and a sub-agent records the red-lead run that spawned it.
-- SQLite cannot drop NOT NULL in place, so the table is rebuilt; existing rows keep every value
-- and get parent_run_id = NULL. Nothing references this table, so the drop is safe.
CREATE TABLE campaign_agent_runs_v2 (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL,
  parent_run_id TEXT REFERENCES campaign_agent_runs_v2(id),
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
  -- NULL while the run is still open.
  finished_at TEXT
);

INSERT INTO campaign_agent_runs_v2 (
  id, org_id, campaign_id, parent_run_id, agent, worker_id, model_id, effort, playbook_id,
  steps, input_tokens, output_tokens, estimated_usd, stop_reason, summary, started_at, finished_at
)
SELECT
  id, org_id, campaign_id, NULL, agent, worker_id, model_id, effort, playbook_id,
  steps, input_tokens, output_tokens, estimated_usd, stop_reason, summary, started_at, finished_at
FROM campaign_agent_runs;

DROP TABLE campaign_agent_runs;
ALTER TABLE campaign_agent_runs_v2 RENAME TO campaign_agent_runs;

CREATE INDEX IF NOT EXISTS idx_campaign_agent_runs_campaign ON campaign_agent_runs(org_id, campaign_id);
CREATE INDEX IF NOT EXISTS idx_campaign_agent_runs_worker ON campaign_agent_runs(org_id, worker_id);
CREATE INDEX IF NOT EXISTS idx_campaign_agent_runs_started ON campaign_agent_runs(org_id, campaign_id, started_at);
-- The startup sweep looks for open rows only.
CREATE INDEX IF NOT EXISTS idx_campaign_agent_runs_open ON campaign_agent_runs(finished_at) WHERE finished_at IS NULL;
