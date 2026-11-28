import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveBackendSrcPath } from '../core/config/paths';
import { createDatabaseClient } from './client';
import { BASELINE_MIGRATION_ID } from './legacyUpgrade';

const BASELINE_TABLES: ReadonlySet<string> = new Set(
  [
    ...readFileSync(resolveBackendSrcPath('db', 'migrations', BASELINE_MIGRATION_ID), 'utf8').matchAll(
      /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([A-Za-z_][A-Za-z0-9_]*)/gi,
    ),
  ].map((m) => m[1]!),
);

const LEGACY_IDS_THROUGH_0012 = [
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
];
const LEGACY_IDS_0013_TO_0015 = ['0013_p4_sources.sql', '0014_audit_run_cost.sql', '0015_gatekeeper_review.sql'];

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDbPath(): string {
  const dir = mkdtempSync(join(tmpdir(), 'antflow-legacy-upgrade-'));
  dirs.push(dir);
  return join(dir, 'antflow.db');
}

function createFreshBaseline(path: string): void {
  createDatabaseClient(path).close();
}

function describeSchema(path: string): Record<string, unknown> {
  const db = new DatabaseSync(path);
  try {
    const out: Record<string, unknown> = {};
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name <> '_migrations' ORDER BY name")
      .all() as { name: string }[];
    for (const { name } of tables) {
      out[name] = {
        cols: db.prepare(`PRAGMA table_xinfo(${name})`).all(),
        fks: db.prepare(`PRAGMA foreign_key_list(${name})`).all(),
        idx: (db.prepare(`PRAGMA index_list(${name})`).all() as { name: string; unique: number }[])
          .map((i) => `${i.name.startsWith('sqlite_autoindex') ? 'auto' : i.name}:${i.unique}`)
          .sort(),
      };
    }
    return out;
  } finally {
    db.close();
  }
}

/** Rewinds a fresh baseline database to the shape the former migrations left at `level`. */
function rewindToLegacy(path: string, level: 12 | 15, ids: readonly string[]): void {
  const db = new DatabaseSync(path);
  try {
    const existingTables = (
      db
        .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name <> '_migrations'")
        .all() as { name: string }[]
    ).map((r) => r.name);
    const postBaselineTables = existingTables.filter((name) => !BASELINE_TABLES.has(name));
    if (postBaselineTables.length > 0) {
      db.exec('PRAGMA foreign_keys = OFF;');
      for (const name of postBaselineTables) {
        db.exec(`DROP TABLE IF EXISTS "${name}";`);
      }
      db.exec('PRAGMA foreign_keys = ON;');
    }

    db.exec(`
      ALTER TABLE security_targets DROP COLUMN pipeline_yaml;
      ALTER TABLE security_targets DROP COLUMN encrypted_env_text;
      ALTER TABLE security_targets DROP COLUMN env_keys_json;
    `);
    if (level === 12) {
      db.exec(`
        DROP TABLE audit_runs;
        DROP TABLE anomaly_clusters;
        ALTER TABLE traffic_events DROP COLUMN request_excerpt;
        ALTER TABLE security_targets DROP COLUMN audit_schedule;
        ALTER TABLE trust_reports DROP COLUMN advisory_review_json;
      `);
    }
    db.exec(`
      CREATE TABLE evaluations (id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE);
      CREATE TABLE variant_results (id TEXT PRIMARY KEY, org_id TEXT NOT NULL REFERENCES organizations(id) ON DELETE CASCADE);
      ALTER TABLE remediation_policies ADD COLUMN confirm_window_minutes INTEGER NOT NULL DEFAULT 10;
      ALTER TABLE remediation_policies ADD COLUMN containment_actions_json TEXT NOT NULL DEFAULT '[]';
      DELETE FROM _migrations;
    `);
    const record = db.prepare('INSERT INTO _migrations (id, applied_at) VALUES (?, ?)');
    for (const id of ids) record.run(id, '2026-11-25T00:00:00.000Z');
  } finally {
    db.close();
  }
}

function appliedMigrations(path: string): string[] {
  const db = new DatabaseSync(path);
  try {
    return (db.prepare('SELECT id FROM _migrations ORDER BY id').all() as { id: string }[]).map((r) => r.id);
  } finally {
    db.close();
  }
}

describe('legacy migration upgrade to the schema baseline', () => {
  it('upgrades a production-level (0012) database to exactly the fresh baseline schema', () => {
    const fresh = tempDbPath();
    createFreshBaseline(fresh);
    expect(appliedMigrations(fresh)[0]).toBe(BASELINE_MIGRATION_ID);

    const legacy = tempDbPath();
    createFreshBaseline(legacy);
    rewindToLegacy(legacy, 12, LEGACY_IDS_THROUGH_0012);
    expect(describeSchema(legacy)).not.toEqual(describeSchema(fresh));

    createDatabaseClient(legacy).close();

    expect(describeSchema(legacy)).toEqual(describeSchema(fresh));
    expect(appliedMigrations(legacy)).toEqual(appliedMigrations(fresh));
  });

  it('upgrades a fully migrated (0015) database by dropping the unused tables only', () => {
    const fresh = tempDbPath();
    createFreshBaseline(fresh);

    const legacy = tempDbPath();
    createFreshBaseline(legacy);
    rewindToLegacy(legacy, 15, [...LEGACY_IDS_THROUGH_0012, ...LEGACY_IDS_0013_TO_0015]);

    createDatabaseClient(legacy).close();
    createDatabaseClient(legacy).close(); // idempotent on restart

    expect(describeSchema(legacy)).toEqual(describeSchema(fresh));
    expect(appliedMigrations(legacy)).toEqual(appliedMigrations(fresh));
  });

  it('refuses databases older than 0012 and leaves them untouched', () => {
    const legacy = tempDbPath();
    createFreshBaseline(legacy);
    rewindToLegacy(legacy, 12, LEGACY_IDS_THROUGH_0012.slice(0, 10));
    const before = describeSchema(legacy);

    expect(() => createDatabaseClient(legacy)).toThrow(/predates migration 0012/);
    expect(describeSchema(legacy)).toEqual(before);
  });
});
