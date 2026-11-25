import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../core/context';
import { targetManifestSchema } from '../engine/contracts/types';
import type { SecurityTargetRecord } from '../targets/targets.repository';
import type { SecurityAdvisoryRecord } from './advisories.repository';
import { assessExposure } from './exposure';
import type { AdvisoryImportResult } from './intel.service';
import { parseOsvAdvisory } from './osv';
import type { LockedPackage, OsvHit } from './osvClient';
import { createOsvWatchdog } from './osvWatchdog.job';

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function lodashAdvisory(id: string, aliases: string[], fixed = '4.17.12') {
  return {
    id,
    aliases,
    summary: 'Prototype pollution in lodash',
    published: '2026-11-20T00:00:00Z',
    severity: [{ type: 'CVSS_V3', score: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' }],
    affected: [{ package: { ecosystem: 'npm', name: 'lodash' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed }] }] }],
  };
}

function setup(lodashVersion: string, osvRecords: Record<string, unknown>) {
  const fixturesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-watchdog-'));
  tempDirs.push(fixturesRoot);
  mkdirSync(path.join(fixturesRoot, 'minibank-mobile'));
  writeFileSync(
    path.join(fixturesRoot, 'minibank-mobile', 'package-lock.json'),
    JSON.stringify({ lockfileVersion: 3, packages: { '': { name: 'app' }, 'node_modules/lodash': { version: lodashVersion } } }),
  );
  const manifest = targetManifestSchema.parse({
    targetId: 'minibank-mobile',
    displayName: 'MiniBank Mobile',
    repoRef: 'backend/fixtures/targets/minibank-mobile',
    runtime: { language: 'node_ts', startCommand: 'npm start', testCommand: 'npm test' },
    dependencyManifests: [{ ecosystem: 'npm', lockfilePath: 'package-lock.json' }],
  });
  const target = { orgId: 'org_1', targetId: 'minibank-mobile', ownerPrincipalId: 'usr_1', manifest } as unknown as SecurityTargetRecord;

  const incidents: Array<{ targetId: string; advisoryId: string | null }> = [];
  const advisories: SecurityAdvisoryRecord[] = [];
  const outcomes: string[] = [];
  // Mirrors intel.importAdvisory: persist the advisory, then the deterministic exposure check.
  // Deliberately no dedupe of its own, so the test proves the watchdog's.
  const importAdvisory = vi.fn(async (_ctx: RequestContext, raw: unknown): Promise<AdvisoryImportResult> => {
    const core = parseOsvAdvisory(raw);
    const record = { advisoryId: core.advisoryId, aliases: core.aliases } as unknown as SecurityAdvisoryRecord;
    if (!advisories.some((a) => a.advisoryId === core.advisoryId)) advisories.push(record);
    const exposure = assessExposure(core, manifest, path.join(fixturesRoot, 'minibank-mobile'));
    const result = exposure.affected
      ? { targetId: target.targetId, outcome: 'incident_opened' as const, incidentId: `inc_${incidents.length + 1}`, resolvedVersion: exposure.resolvedVersion }
      : { targetId: target.targetId, outcome: 'not_affected' as const, reason: exposure.reason };
    if (result.outcome === 'incident_opened') incidents.push({ targetId: target.targetId, advisoryId: core.advisoryId });
    outcomes.push(result.outcome);
    return { advisory: record, createdNew: true, results: [result] };
  });

  let served = Object.keys(osvRecords);
  const queried: LockedPackage[][] = [];
  const osv = {
    queryBatch: vi.fn(async (packages: readonly LockedPackage[]): Promise<OsvHit[]> => {
      queried.push([...packages]);
      return served.map((vulnId) => ({ vulnId, modified: null, packageIndexes: [0] }));
    }),
    getVuln: vi.fn(async (id: string) => osvRecords[id]),
  };
  const watchdog = createOsvWatchdog({
    targets: { listAll: async () => [target] },
    advisories: { listByOrg: async () => [...advisories] },
    incidents: { list: async () => [...incidents] },
    intel: { importAdvisory },
    osv,
    clock: { now: () => new Date('2026-11-25T00:00:00Z') },
    fixturesRoot,
  });
  return { watchdog, incidents, outcomes, osv, queried, importAdvisory, serve: (ids: string[]) => { served = ids; } };
}

describe('I-3 (npm) — OSV watchdog opens at most one incident per (target, advisory incl. aliases)', () => {
  it('queries the exact locked version and opens one incident for the same advisory seen twice', async () => {
    const { watchdog, incidents, queried, osv } = setup('4.17.11', { 'GHSA-aaaa': lodashAdvisory('GHSA-aaaa', ['CVE-2099-0001']) });
    expect((await watchdog.tick()).incidentsOpened).toBe(1);
    expect(queried[0]).toEqual([{ ecosystem: 'npm', name: 'lodash', version: '4.17.11' }]);
    const second = await watchdog.tick();
    expect(second.incidentsOpened).toBe(0);
    expect(second.skippedKnown).toBe(1);
    expect(incidents).toHaveLength(1);
    // Known ids are skipped before the full record is even fetched.
    expect(osv.getVuln).toHaveBeenCalledTimes(1);
  });

  it('an alias of an already imported advisory opens nothing new', async () => {
    const { watchdog, incidents, serve, importAdvisory } = setup('4.17.11', {
      'GHSA-aaaa': lodashAdvisory('GHSA-aaaa', ['CVE-2099-0001']),
      'CVE-2099-0001': lodashAdvisory('CVE-2099-0001', ['GHSA-aaaa']),
    });
    serve(['GHSA-aaaa']);
    await watchdog.tick();
    serve(['CVE-2099-0001']);
    expect((await watchdog.tick()).incidentsOpened).toBe(0);
    expect(incidents).toHaveLength(1);
    expect(importAdvisory).toHaveBeenCalledTimes(1);
  });

  it('a locked version outside the affected range is not_affected, never an incident', async () => {
    const { watchdog, incidents, outcomes } = setup('4.17.21', { 'GHSA-bbbb': lodashAdvisory('GHSA-bbbb', [], '4.17.12') });
    expect((await watchdog.tick()).incidentsOpened).toBe(0);
    expect(outcomes).toEqual(['not_affected']);
    expect(incidents).toHaveLength(0);
  });
});
