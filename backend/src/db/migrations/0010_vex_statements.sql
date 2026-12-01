-- Design §6: an advisory campaign that exits at steps 1-3 records a VEX statement instead of an
-- incident; step 4 records `exploitable` with the incident it opened. One statement per target
-- and advisory, replaced when the chain runs again; a human review is required before a negative
-- statement is exported as `not_affected`.
CREATE TABLE IF NOT EXISTS vex_statements (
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

CREATE UNIQUE INDEX IF NOT EXISTS idx_vex_statements_target_advisory
  ON vex_statements(org_id, target_id, advisory_id);
