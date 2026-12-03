-- One row per tool call an agent made during a campaign run, so the UI can show what each agent
-- called and what came back. Input and output are stored redacted (secrets) and masked (test
-- principal values), truncated to a few KB; they are display excerpts, never replayed.
CREATE TABLE campaign_tool_calls (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  campaign_id TEXT NOT NULL,
  run_id TEXT NOT NULL REFERENCES "campaign_agent_runs"(id) ON DELETE CASCADE,
  -- The model step (1-based) that issued the call, and its order inside that step.
  step INTEGER NOT NULL,
  seq INTEGER NOT NULL,
  tool_name TEXT NOT NULL,
  input_excerpt TEXT NOT NULL,
  output_excerpt TEXT NOT NULL,
  is_error INTEGER NOT NULL DEFAULT 0,
  recorded_at TEXT NOT NULL
);

CREATE INDEX idx_campaign_tool_calls_run ON campaign_tool_calls(org_id, run_id, step, seq);
