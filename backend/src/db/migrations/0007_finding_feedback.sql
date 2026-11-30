-- Design §10.1: engineer-in-the-loop verdicts on a confirmed finding (incident). Append-only;
-- the latest row is the current verdict. Non-TP verdicts also close the incident if still open.
CREATE TABLE IF NOT EXISTS finding_feedback (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  incident_id TEXT NOT NULL,
  verdict TEXT NOT NULL,
  note TEXT,
  duplicate_of_incident_id TEXT,
  actor_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_finding_feedback_incident
  ON finding_feedback(org_id, incident_id, created_at);
