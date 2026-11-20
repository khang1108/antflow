import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { drizzle, type SqliteRemoteDatabase } from 'drizzle-orm/sqlite-proxy';
import * as schema from './schema';

export type AppDatabase = SqliteRemoteDatabase<typeof schema>;

export interface DatabaseClient {
  db: AppDatabase;
  raw: DatabaseSync;
  withTransaction: <T>(fn: () => Promise<T>) => Promise<T>;
  close: () => void;
}

const DEFAULT_MIGRATIONS_DIR = join(
  dirname(fileURLToPath(import.meta.url)),
  'migrations',
);

function runMigrations(sqlite: DatabaseSync, migrationsDir: string): void {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    );
  `);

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
    sqlite.exec('BEGIN IMMEDIATE');
    try {
      sqlite.exec(sql);
      recordStmt.run(file, new Date().toISOString());
      sqlite.exec('COMMIT');
    } catch (error) {
      sqlite.exec('ROLLBACK');
      throw error;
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

  let txDepth = 0;
  const withTransaction = async <T>(fn: () => Promise<T>): Promise<T> => {
    const depth = txDepth;
    txDepth += 1;
    const savepoint = `sp_tx_${depth}`;

    if (depth === 0) {
      sqlite.exec('BEGIN IMMEDIATE');
    } else {
      sqlite.exec(`SAVEPOINT ${savepoint}`);
    }

    try {
      const result = await fn();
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
    } finally {
      txDepth -= 1;
    }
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
