CREATE TABLE IF NOT EXISTS watchdog_poll_runs (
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

CREATE INDEX IF NOT EXISTS idx_watchdog_poll_runs_org_completed
  ON watchdog_poll_runs(org_id, completed_at DESC);

CREATE TABLE IF NOT EXISTS watchdog_advisory_assessments (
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

CREATE INDEX IF NOT EXISTS idx_watchdog_advisory_assessments_org_disp_score
  ON watchdog_advisory_assessments(org_id, disposition, system_impact_score DESC);
