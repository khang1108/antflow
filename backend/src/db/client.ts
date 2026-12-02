import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { drizzle, type SqliteRemoteDatabase } from 'drizzle-orm/sqlite-proxy';
import { resolveBackendSrcPath } from '../core/config/paths';
import * as schema from './schema';

export type AppDatabase = SqliteRemoteDatabase<typeof schema>;

export interface DatabaseClient {
  db: AppDatabase;
  raw: DatabaseSync;
  withTransaction: <T>(fn: () => Promise<T>) => Promise<T>;
  close: () => void;
}

const DEFAULT_MIGRATIONS_DIR = resolveBackendSrcPath('db', 'migrations');

function runMigrations(sqlite: DatabaseSync, migrationsDir: string): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

  // Databases created by the pre-baseline 0001-0015 migrations are no longer upgraded in place.
  const applied = sqlite.prepare('SELECT id FROM _migrations').all() as { id: string }[];
  if (applied.length > 0 && !applied.some((row) => row.id === '0001_baseline.sql')) {
    throw new Error('Database predates the 0001_baseline.sql schema; recreate it or upgrade it with an older AntFlow release first');
  }

  const files = readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  const checkStmt = sqlite.prepare('SELECT 1 FROM _migrations WHERE id = ?');
  const recordStmt = sqlite.prepare(
    'INSERT INTO _migrations (id, applied_at) VALUES (?, ?)',
  );

  for (const file of files) {
    const existing = checkStmt.get(file);
    if (existing) continue;

    const sql = readFileSync(join(migrationsDir, file), 'utf8');
    // SQLite's table-rebuild procedure: with foreign keys enforced, dropping a parent table would
    // cascade-delete its children. Enforcement is switched off for the migration (the pragma is a
    // no-op inside a transaction, so it is set first) and every constraint is checked before COMMIT.
    sqlite.exec('PRAGMA foreign_keys = OFF');
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      sqlite.exec(sql);
      const violations = sqlite.prepare('PRAGMA foreign_key_check').all();
      if (violations.length > 0) {
        throw new Error(`Migration ${file} leaves ${violations.length} foreign key violation(s), e.g. ${JSON.stringify(violations[0])}`);
      }
      recordStmt.run(file, new Date().toISOString());
      sqlite.exec('COMMIT');
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
    } finally {
      sqlite.exec('PRAGMA foreign_keys = ON');
    }
  }
}

export function createDatabaseClient(
  dbPath: string,
  migrationsDir = DEFAULT_MIGRATIONS_DIR,
): DatabaseClient {
  if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
  }

  const sqlite = new DatabaseSync(dbPath);
  if (dbPath !== ':memory:') {
    sqlite.exec('PRAGMA journal_mode = WAL;');
  }
  sqlite.exec('PRAGMA foreign_keys = ON;');

  runMigrations(sqlite, migrationsDir);

  const db = drizzle(
    async (sql, params, method) => {
      const bound = params as SQLInputValue[];
      const stmt = sqlite.prepare(sql);
      if (method === 'run') {
        stmt.run(...bound);
        return { rows: [] };
      }
      if (method === 'get') {
        const row = stmt.get(...bound) as Record<string, unknown> | undefined;
        return {
          rows: row
            ? (Object.values(row) as unknown[])
            : (undefined as unknown as unknown[]),
        };
      }
      const rows = stmt.all(...bound) as Record<string, unknown>[];
      return {
        rows: rows.map((row) => Object.values(row) as unknown[]),
      };
    },
    { schema },
  );

  // Top-level transactions are serialized through a mutex; nested calls made inside the
  // same async context (tracked via AsyncLocalStorage) become savepoints. This keeps
  // concurrent requests/jobs from interleaving into one shared SQLite transaction.
  const txContext = new AsyncLocalStorage<{ depth: number }>();
  let txQueue: Promise<unknown> = Promise.resolve();

  const runInTransaction = async <T>(fn: () => Promise<T>, depth: number): Promise<T> => {
    const savepoint = `sp_tx_${depth}`;
    if (depth === 0) {
      sqlite.exec('BEGIN IMMEDIATE');
    } else {
      sqlite.exec(`SAVEPOINT ${savepoint}`);
    }

    try {
      const result = await txContext.run({ depth: depth + 1 }, fn);
      if (depth === 0) {
        sqlite.exec('COMMIT');
      } else {
        sqlite.exec(`RELEASE SAVEPOINT ${savepoint}`);
      }
      return result;
    } catch (error) {
      if (depth === 0) {
        sqlite.exec('ROLLBACK');
      } else {
        sqlite.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        sqlite.exec(`RELEASE SAVEPOINT ${savepoint}`);
      }
      throw error;
    }
  };

  const withTransaction = async <T>(fn: () => Promise<T>): Promise<T> => {
    const current = txContext.getStore();
    if (current) {
      return runInTransaction(fn, current.depth);
    }
    const run = txQueue.then(() => runInTransaction(fn, 0));
    txQueue = run.catch(() => undefined);
    return run;
  };

  return {
    db,
    raw: sqlite,
    withTransaction,
    close: () => {
      sqlite.close();
    },
  };
}
