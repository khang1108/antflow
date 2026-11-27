CREATE TABLE IF NOT EXISTS watchdog_configs (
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

CREATE TABLE IF NOT EXISTS threat_bulletins (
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

CREATE TABLE IF NOT EXISTS threat_hunt_runs (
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

CREATE INDEX IF NOT EXISTS idx_threat_bulletins_org_created
  ON threat_bulletins(org_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_threat_hunt_runs_dedupe
  ON threat_hunt_runs(org_id, bulletin_id, target_id, head_commit);
