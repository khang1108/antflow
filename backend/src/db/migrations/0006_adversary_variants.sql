-- Design §9: held-out variants written by the `variant-adversary` agent for one confirmed finding.
-- Blue and Red never read this table; only the Trust Gate (G3) loads it, through
-- workforce/roles/arbiter/variants/adversary/heldOutStore.ts (static-import test enforces it).
CREATE TABLE IF NOT EXISTS adversary_variants (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  incident_id TEXT NOT NULL,
  finding_key TEXT NOT NULL,
  scenario_json TEXT NOT NULL,
  created_by_worker_id TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_adversary_variants_finding
  ON adversary_variants(org_id, incident_id, finding_key);
