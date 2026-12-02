-- Design §10.2: a proposed skill version must pass regression on the answer-key targets without
-- dropping recall or precision before it can be approved. The run's outcome lives on the version.
ALTER TABLE skill_versions ADD COLUMN regression_status TEXT;
ALTER TABLE skill_versions ADD COLUMN regression_json TEXT;
ALTER TABLE skill_versions ADD COLUMN regression_completed_at TEXT;

-- Design §10 row 1 / §10.2 trigger 2: an engineer reports a bug the system missed. There is no
-- incident for it, so it is recorded per target; it feeds skill-improver and the eval data.
CREATE TABLE IF NOT EXISTS missed_bug_reports (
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

CREATE INDEX IF NOT EXISTS idx_missed_bug_reports_target
  ON missed_bug_reports(org_id, target_id, created_at);
