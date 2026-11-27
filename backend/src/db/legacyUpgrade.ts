import type { DatabaseSync } from 'node:sqlite';

/**
 * One-time bridge from the former 15 numbered migrations to `0001_baseline.sql`.
 *
 * Databases created before the squash recorded `0001_initial.sql` ... `0015_gatekeeper_review.sql`
 * in `_migrations`. Re-running the baseline on them would fail (tables already exist), and skipping
 * it would leave anything after their last applied migration missing. So instead this applies the
 * deltas they still lack, drops the tables and columns the baseline removed, and records the
 * baseline as applied. The oldest supported starting point is 0012, the level production was last deployed at
 * (`ecfdb36`); anything older is refused loudly rather than half-upgraded.
 *
 * Delete this file (and its call in `client.ts`) once every deployed database has been upgraded.
 */

export const BASELINE_MIGRATION_ID = '0001_baseline.sql';

const LEGACY_REQUIRED_IDS = [
  '0001_initial.sql',
  '0002_auth.sql',
  '0003_oauth_identities.sql',
  '0004_worker_profile_fields.sql',
  '0005_iam_capability_grants.sql',
  '0006_github_installations.sql',
  '0007_llm_provider_configs.sql',
  '0008_security_incidents.sql',
  '0009_llm_allowed_models.sql',
  '0010_trust_reports.sql',
  '0011_rollouts_containment.sql',
  '0012_shield_lifecycle.sql',
] as const;

/** Verbatim SQL of the former migrations newer than the oldest supported starting point. */
const LEGACY_CATCH_UP: readonly { id: string; sql: string }[] = [
  {
    id: '0013_p4_sources.sql',
    sql: `
CREATE TABLE IF NOT EXISTS audit_runs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  audit_scope TEXT NOT NULL,
  trigger TEXT NOT NULL DEFAULT 'manual',
  base_ref TEXT,
  head_commit TEXT,
  status TEXT NOT NULL DEFAULT 'running',
  hypotheses_json TEXT NOT NULL DEFAULT '[]',
  incident_ids_json TEXT NOT NULL DEFAULT '[]',
  error TEXT,
  requested_by TEXT NOT NULL,
  started_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_runs_org_target ON audit_runs(org_id, target_id, started_at);

CREATE TABLE IF NOT EXISTS anomaly_clusters (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL,
  cluster_key TEXT NOT NULL,
  kind TEXT NOT NULL,
  path TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open',
  event_count INTEGER NOT NULL DEFAULT 0,
  evidence_json TEXT NOT NULL DEFAULT '{}',
  triage_label TEXT,
  triage_json TEXT,
  last_triaged_at TEXT,
  incident_id TEXT REFERENCES security_incidents(id) ON DELETE SET NULL,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(org_id, cluster_key)
);
CREATE INDEX IF NOT EXISTS idx_anomaly_clusters_org_status ON anomaly_clusters(org_id, status, last_seen_at);

ALTER TABLE traffic_events ADD COLUMN request_excerpt TEXT;
ALTER TABLE security_targets ADD COLUMN audit_schedule TEXT NOT NULL DEFAULT 'off';
`,
  },
  {
    id: '0014_audit_run_cost.sql',
    sql: `
ALTER TABLE audit_runs ADD COLUMN model_id TEXT;
ALTER TABLE audit_runs ADD COLUMN input_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE audit_runs ADD COLUMN output_tokens INTEGER NOT NULL DEFAULT 0;
ALTER TABLE audit_runs ADD COLUMN estimated_usd REAL;
`,
  },
  {
    id: '0015_gatekeeper_review.sql',
    sql: `
ALTER TABLE trust_reports ADD COLUMN advisory_review_json TEXT;
`,
  },
];

const LEGACY_IDS: readonly string[] = [...LEGACY_REQUIRED_IDS, ...LEGACY_CATCH_UP.map((m) => m.id)];

/**
 * Brings a database created by the former migrations up to the baseline. No-op for fresh or
 * already-upgraded databases. Must run after `_migrations` exists and before the migration loop.
 */
export function upgradeLegacyDatabase(sqlite: DatabaseSync): void {
  const applied = new Set(
    (sqlite.prepare('SELECT id FROM _migrations').all() as { id: string }[]).map((row) => row.id),
  );
  if (!applied.has('0001_initial.sql')) return;

  const missingRequired = LEGACY_REQUIRED_IDS.filter((id) => !applied.has(id));
  if (missingRequired.length > 0) {
    throw new Error(
      `Database predates migration 0012 (missing ${missingRequired.join(', ')}); ` +
        'it cannot be upgraded to the schema baseline automatically.',
    );
  }

  sqlite.exec('BEGIN IMMEDIATE');
  try {
    for (const migration of LEGACY_CATCH_UP) {
      if (!applied.has(migration.id)) sqlite.exec(migration.sql);
    }
    sqlite.exec(`
      DROP TABLE IF EXISTS variant_results;
      DROP TABLE IF EXISTS evaluations;
      ALTER TABLE remediation_policies DROP COLUMN confirm_window_minutes;
      ALTER TABLE remediation_policies DROP COLUMN containment_actions_json;
    `);
    const forget = sqlite.prepare('DELETE FROM _migrations WHERE id = ?');
    for (const id of LEGACY_IDS) forget.run(id);
    sqlite
      .prepare('INSERT INTO _migrations (id, applied_at) VALUES (?, ?)')
      .run(BASELINE_MIGRATION_ID, new Date().toISOString());
    sqlite.exec('COMMIT');
  } catch (error) {
    sqlite.exec('ROLLBACK');
    throw error;
  }
}
