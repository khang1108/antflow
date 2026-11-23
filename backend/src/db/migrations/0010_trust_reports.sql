-- P2: Trust Gate reports, per-incident LLM/sandbox cost records and Bad Patch Bench runs.
CREATE TABLE IF NOT EXISTS trust_reports (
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
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_trust_reports_org_incident ON trust_reports(org_id, incident_id, created_at);
CREATE INDEX IF NOT EXISTS idx_trust_reports_org_finding ON trust_reports(org_id, finding_id, created_at);

CREATE TABLE IF NOT EXISTS cost_records (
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
CREATE INDEX IF NOT EXISTS idx_cost_records_org_incident ON cost_records(org_id, incident_id, recorded_at);

CREATE TABLE IF NOT EXISTS bench_runs (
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
CREATE INDEX IF NOT EXISTS idx_bench_runs_org_target ON bench_runs(org_id, target_id, completed_at);
