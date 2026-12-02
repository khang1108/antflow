-- Design §10.2: skill-improver / patch-strategy-improver only *propose* a new version of a skill
-- pack; a human approves it before `load_skill` serves it (org-scoped override of the shipped
-- SKILL.md body). Trigger is a confirmed finding (red) or a held-out bypass (blue).
CREATE TABLE IF NOT EXISTS skill_versions (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  skill_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  team TEXT NOT NULL,
  body TEXT NOT NULL,
  rationale TEXT NOT NULL,
  proposed_by_agent TEXT NOT NULL,
  trigger_kind TEXT NOT NULL,
  trigger_ref TEXT NOT NULL,
  target_id TEXT NOT NULL,
  status TEXT NOT NULL,
  reviewed_by TEXT,
  reviewed_at TEXT,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_skill_versions_version
  ON skill_versions(org_id, skill_id, version);
CREATE INDEX IF NOT EXISTS idx_skill_versions_status
  ON skill_versions(org_id, status, created_at);
