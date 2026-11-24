import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

it('0012 preserves existing notification delivery state and allows expiry-scoped reminders', () => {
  const db = new DatabaseSync(':memory:');
  const directory = fileURLToPath(new URL('./migrations/', import.meta.url));
  try {
    // Foreign keys are deliberately disabled for this migration-only fixture.
    for (const file of readdirSync(directory).filter(f => f.endsWith('.sql') && f < '0012').sort()) {
      db.exec(readFileSync(`${directory}/${file}`, 'utf8'));
    }
    db.exec('PRAGMA foreign_keys = OFF');
    db.exec(`INSERT INTO notification_outbox (id, org_id, incident_id, event_kind, channel_id, severity, title, summary, deep_link, created_at, status, attempts, read_at)
      VALUES ('old', 'org', 'incident', 'failed', 'in_app', 'HIGH', 'Title', 'Summary', '/incidents/incident', '2026-01-01', 'sent', 2, '2026-01-02')`);
    db.exec(readFileSync(`${directory}/0012_shield_lifecycle.sql`, 'utf8'));
    expect(db.prepare('SELECT status, attempts, read_at, dedupe_key FROM notification_outbox WHERE id = ?').get('old')).toMatchObject({ status: 'sent', attempts: 2, read_at: '2026-01-02', dedupe_key: '' });
    const insert = db.prepare(`INSERT INTO notification_outbox (id, org_id, incident_id, event_kind, channel_id, severity, title, summary, deep_link, created_at, dedupe_key)
      VALUES (?, 'org', 'incident', 'containment_expiring', 'in_app', 'HIGH', 'Title', 'Summary', '/incidents/incident', '2026-01-01', ?)`);
    insert.run('one', 'action:expiry-1');
    insert.run('two', 'action:expiry-2');
    expect(() => insert.run('duplicate', 'action:expiry-1')).toThrow(/UNIQUE/);
    expect(db.prepare('SELECT COUNT(*) AS count FROM notification_outbox').get()).toMatchObject({ count: 3 });
  } finally { db.close(); }
});
