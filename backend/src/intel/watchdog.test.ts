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
import { createOsvWatchdog, createOsvWatchdogJob, lockedPackagesOf } from './osvWatchdog.job';
import { createWatchdogRepository } from './watchdogConfig.repository';
import { createDatabaseClient } from '../db/client';
import { organizations } from '../db/schema';
import { createReachabilityStep } from '../incidents/pipeline/02-reachability.step';
import { INCIDENT_TRANSITIONS } from '../incidents/incidents.stateMachine';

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

  it('enforces maxNewIncidents per org so one org hitting its cap does not starve another', async () => {
    const fixturesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-watchdog-multiorg-'));
    tempDirs.push(fixturesRoot);
    for (const dir of ['app-a', 'app-b']) {
      mkdirSync(path.join(fixturesRoot, dir));
      writeFileSync(
        path.join(fixturesRoot, dir, 'package-lock.json'),
        JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/lodash': { version: '4.17.11' } } }),
      );
    }
    const mkTarget = (orgId: string, targetId: string) =>
      ({
        orgId,
        targetId,
        ownerPrincipalId: `usr_${orgId}`,
        manifest: targetManifestSchema.parse({
          targetId,
          displayName: targetId,
          repoRef: `backend/fixtures/targets/${targetId}`,
          runtime: { language: 'node_ts', startCommand: 'npm start', testCommand: 'npm test' },
          dependencyManifests: [{ ecosystem: 'npm', lockfilePath: 'package-lock.json' }],
        }),
      }) as unknown as SecurityTargetRecord;

    const targetA = mkTarget('org_1', 'app-a');
    const targetB = mkTarget('org_2', 'app-b');
    const opened: Array<{ orgId: string; advisoryId: string }> = [];
    const records: Record<string, unknown> = {
      'GHSA-0001': lodashAdvisory('GHSA-0001', []),
      'GHSA-0002': lodashAdvisory('GHSA-0002', []),
    };
    const watchdog = createOsvWatchdog({
      targets: { listAll: async () => [targetA, targetB] },
      advisories: { listByOrg: async () => [] },
      incidents: { list: async () => [] },
      intel: {
        importAdvisory: vi.fn(async (ctx: RequestContext, raw: unknown, opts?: { targetIds?: string[] }) => {
          const core = parseOsvAdvisory(raw);
          const tid = opts?.targetIds?.[0] ?? '';
          opened.push({ orgId: ctx.orgId, advisoryId: core.advisoryId });
          return {
            advisory: { advisoryId: core.advisoryId, aliases: [] } as unknown as SecurityAdvisoryRecord,
            createdNew: true,
            results: [{ targetId: tid, outcome: 'incident_opened' as const, incidentId: `inc_${opened.length}`, resolvedVersion: '4.17.11' }],
          };
        }),
      },
      osv: {
        queryBatch: vi.fn(async () => [
          { vulnId: 'GHSA-0001', modified: null, packageIndexes: [0] },
          { vulnId: 'GHSA-0002', modified: null, packageIndexes: [0] },
        ]),
        getVuln: vi.fn(async (id: string) => records[id]),
      },
      clock: { now: () => new Date('2026-11-25T00:00:00Z') },
      fixturesRoot,
      budget: { maxPackages: 100, maxAdvisories: 10, maxNewIncidents: 1 },
    });

    const tick = await watchdog.tick();
    expect(tick.incidentsOpened).toBe(2);
    expect(opened).toEqual([
      { orgId: 'org_1', advisoryId: 'GHSA-0001' },
      { orgId: 'org_2', advisoryId: 'GHSA-0001' },
    ]);
  });

  it('tickForOrg isolates OSV queries, incidents, and counts strictly to the requested orgId', async () => {
    const fixturesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-watchdog-orgiso-'));
    tempDirs.push(fixturesRoot);
    mkdirSync(path.join(fixturesRoot, 'app-a'));
    mkdirSync(path.join(fixturesRoot, 'app-b'));
    writeFileSync(
      path.join(fixturesRoot, 'app-a', 'package-lock.json'),
      JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/lodash': { version: '4.17.11' } } }),
    );
    writeFileSync(
      path.join(fixturesRoot, 'app-b', 'package-lock.json'),
      JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/axios': { version: '0.21.1' } } }),
    );

    const mkTarget = (orgId: string, targetId: string) =>
      ({
        orgId,
        targetId,
        ownerPrincipalId: `usr_${orgId}`,
        manifest: targetManifestSchema.parse({
          targetId,
          displayName: targetId,
          repoRef: `backend/fixtures/targets/${targetId}`,
          runtime: { language: 'node_ts', startCommand: 'npm start', testCommand: 'npm test' },
          dependencyManifests: [{ ecosystem: 'npm', lockfilePath: 'package-lock.json' }],
        }),
      }) as unknown as SecurityTargetRecord;

    const targetA = mkTarget('org_1', 'app-a');
    const targetB = mkTarget('org_2', 'app-b');
    const queriedBatches: LockedPackage[][] = [];
    const openedByOrg: string[] = [];

    const job = createOsvWatchdogJob({
      targets: {
        listAll: async () => [targetA, targetB],
        listByOrg: async (orgId) => (orgId === 'org_1' ? [targetA] : [targetB]),
      },
      advisories: { listByOrg: async () => [] },
      incidents: { list: async () => [] },
      intel: {
        importAdvisory: vi.fn(async (ctx: RequestContext, raw: unknown, opts?: { targetIds?: string[] }) => {
          const core = parseOsvAdvisory(raw);
          openedByOrg.push(ctx.orgId);
          return {
            advisory: { advisoryId: core.advisoryId, aliases: [] } as unknown as SecurityAdvisoryRecord,
            createdNew: true,
            results: [
              {
                targetId: opts?.targetIds?.[0] ?? '',
                outcome: 'incident_opened' as const,
                incidentId: `inc_${openedByOrg.length}`,
                resolvedVersion: '4.17.11',
              },
            ],
          };
        }),
      },
      osv: {
        queryBatch: vi.fn(async (pkgs) => {
          queriedBatches.push([...pkgs]);
          return [{ vulnId: 'GHSA-org1-only', modified: null, packageIndexes: [0] }];
        }),
        getVuln: vi.fn(async () => lodashAdvisory('GHSA-org1-only', [])),
      },
      clock: { now: () => new Date('2026-11-25T00:00:00Z') },
      fixturesRoot,
    });

    const org1Result = await job.tickForOrg('org_1');
    expect(org1Result).toEqual({
      packagesQueried: 1,
      advisoriesFetched: 1,
      incidentsOpened: 1,
      skippedKnown: 0,
      truncated: false,
    });
    // Org 2's axios package was NEVER queried, Org 2 opened 0 incidents, and Org 2's status stays null!
    expect(queriedBatches).toEqual([[{ ecosystem: 'npm', name: 'lodash', version: '4.17.11' }]]);
    expect(openedByOrg).toEqual(['org_1']);
    expect(job.status('org_2').lastTick).toBeNull();
    expect(job.status().lastTick).toBeNull();
    expect(job.status('org_1').lastTick?.incidentsOpened).toBe(1);
  });
});

describe('I-3 — PyPI, Composer and Maven lockfiles', () => {
  function target(files: Record<string, string>, manifests: Array<{ ecosystem: string; lockfilePath: string }>, language = 'node_ts') {
    const root = mkdtempSync(path.join(tmpdir(), 'antflow-lockfiles-'));
    tempDirs.push(root);
    mkdirSync(path.join(root, 'svc'));
    for (const [name, content] of Object.entries(files)) writeFileSync(path.join(root, 'svc', name), content);
    const manifest = targetManifestSchema.parse({
      targetId: 'svc',
      displayName: 'Svc',
      repoRef: 'backend/fixtures/targets/svc',
      runtime: { language, startCommand: 'start', testCommand: 'test' },
      dependencyManifests: manifests,
    });
    return { fixturesRoot: root, targetRoot: path.join(root, 'svc'), manifest };
  }

  function advisory(ecosystem: string, name: string, fixed: string) {
    return parseOsvAdvisory({
      id: `GHSA-${ecosystem}`,
      summary: `Bug in ${name}`,
      published: '2026-11-20T00:00:00Z',
      database_specific: { severity: 'HIGH' },
      affected: [{ package: { ecosystem, name }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }, { fixed }] }] }],
    });
  }

  async function reachability(fixturesRoot: string, ecosystem: string, pkg: string, version: string, language = 'node_ts') {
    const step = createReachabilityStep({
      fixturesRoot,
      targets: { getByTargetId: async () => ({ manifest: { runtime: { language } } }) as unknown as SecurityTargetRecord },
    });
    const incident = {
      id: 'inc_1',
      targetId: 'svc',
      source: 'cve',
      detail: {
        digest: { ecosystem, package: pkg, vulnerableSymbols: [], symbolsVerified: false },
        exposure: { resolvedVersion: version },
      },
    };
    return step.run({ ctx: { orgId: 'org_1', actorId: 'usr_1', correlationId: 'c' }, incident, incidents: {} } as unknown as Parameters<typeof step.run>[0]);
  }

  it('Composer: exact match on composer.lock, then stops at unsupported_runtime (never not_reachable)', async () => {
    const t = target(
      { 'composer.lock': JSON.stringify({ packages: [{ name: 'Guzzlehttp/Guzzle', version: 'v7.4.1' }], 'packages-dev': [] }) },
      [{ ecosystem: 'packagist', lockfilePath: 'composer.lock' }],
    );
    const exposure = assessExposure(advisory('Packagist', 'guzzlehttp/guzzle', '7.4.5'), t.manifest, t.targetRoot);
    expect(exposure).toMatchObject({ affected: true, resolvedVersion: '7.4.1' });
    expect(lockedPackagesOf(t.manifest, t.targetRoot)).toEqual([{ ecosystem: 'packagist', name: 'guzzlehttp/guzzle', version: '7.4.1' }]);
    expect(await reachability(t.fixturesRoot, 'packagist', 'guzzlehttp/guzzle', '7.4.1')).toMatchObject({ kind: 'terminal', status: 'unsupported_runtime' });
    expect(INCIDENT_TRANSITIONS.triaging).toContain('unsupported_runtime');
  });

  it('Maven: gradle.lockfile and literal pom.xml versions match; fixed versions do not; reachability is unsupported', async () => {
    const t = target(
      {
        'gradle.lockfile': 'com.fasterxml.jackson.core:jackson-databind:2.13.0=compileClasspath\nempty=\n',
        'pom.xml': '<project><dependencies><dependency><groupId>org.yaml</groupId><artifactId>snakeyaml</artifactId><version>${snake.version}</version></dependency></dependencies></project>',
      },
      [
        { ecosystem: 'maven', lockfilePath: 'gradle.lockfile' },
        { ecosystem: 'maven', lockfilePath: 'pom.xml' },
      ],
    );
    expect(assessExposure(advisory('Maven', 'com.fasterxml.jackson.core:jackson-databind', '2.13.4'), t.manifest, t.targetRoot)).toMatchObject({
      affected: true,
      resolvedVersion: '2.13.0',
      lockfilePath: 'gradle.lockfile',
    });
    expect(assessExposure(advisory('Maven', 'com.fasterxml.jackson.core:jackson-databind', '2.12.0'), t.manifest, t.targetRoot).affected).toBe(false);
    // A property reference is never guessed into a version.
    expect(assessExposure(advisory('Maven', 'org.yaml:snakeyaml', '2.0'), t.manifest, t.targetRoot).affected).toBe(false);
    expect(await reachability(t.fixturesRoot, 'maven', 'com.fasterxml.jackson.core:jackson-databind', '2.13.0')).toMatchObject({
      kind: 'terminal',
      status: 'unsupported_runtime',
    });
  });

  it('PyPI: poetry.lock and pinned requirements.txt match with PEP 503 names; unpinned lines ignored; PEP 440 extras fail closed', () => {
    const t = target(
      {
        'poetry.lock': '[[package]]\nname = "PyYAML"\nversion = "5.3"\n\n[package.dependencies]\nfoo = "*"\n\n[[package]]\nname = "idna"\nversion = "3.7"\n',
        'requirements.txt': '# pins\nRequests[socks]==2.19.1 ; python_version > "3"\nflask>=2.0\n-r other.txt\nDjango==4.2.0rc1\n',
      },
      [
        { ecosystem: 'pypi', lockfilePath: 'poetry.lock' },
        { ecosystem: 'pypi', lockfilePath: 'requirements.txt' },
      ],
    );
    expect(assessExposure(advisory('PyPI', 'pyyaml', '5.4'), t.manifest, t.targetRoot)).toMatchObject({ affected: true, resolvedVersion: '5.3' });
    expect(assessExposure(advisory('PyPI', 'requests', '2.20.0'), t.manifest, t.targetRoot)).toMatchObject({
      affected: true,
      resolvedVersion: '2.19.1',
      lockfilePath: 'requirements.txt',
    });
    expect(assessExposure(advisory('PyPI', 'flask', '2.3.0'), t.manifest, t.targetRoot).affected).toBe(false);
    expect(() => assessExposure(advisory('PyPI', 'django', '4.2.1'), t.manifest, t.targetRoot)).toThrow(/non-semver/);
  });

  it('npm is unchanged and a target with an unsupported runtime language stops at unsupported_runtime', async () => {
    const t = target({ 'package-lock.json': JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/lodash': { version: '4.17.11' } } }) }, [
      { ecosystem: 'npm', lockfilePath: 'package-lock.json' },
    ]);
    expect(assessExposure(advisory('npm', 'lodash', '4.17.12'), t.manifest, t.targetRoot)).toMatchObject({ affected: true, resolvedVersion: '4.17.11' });
    expect(() => assessExposure(advisory('PyPI', 'pyyaml', '5.4'), t.manifest, t.targetRoot)).toThrow(/declares no pypi lockfile/);
    expect(await reachability(t.fixturesRoot, 'npm', 'lodash', '4.17.11', 'other')).toMatchObject({ kind: 'terminal', status: 'unsupported_runtime' });
  });
});

describe('Watchdog repository — poll runs & contextual advisory assessments', () => {
  it('records/lists poll runs (sync + async) and upserts/queries assessments ordered by system impact', async () => {
    const dbClient = createDatabaseClient(':memory:');
    try {
      await dbClient.db.insert(organizations).values([
        { id: 'org_1', name: 'Org 1', createdAt: '2026-11-28T00:00:00Z', updatedAt: '2026-11-28T00:00:00Z' },
        { id: 'org_2', name: 'Org 2', createdAt: '2026-11-28T00:00:00Z', updatedAt: '2026-11-28T00:00:00Z' },
      ]);
      const repo = createWatchdogRepository(dbClient);

      expect(await repo.getLatestPollRun('org_1')).toBeNull();
      expect(repo.getLatestPollRunSync('org_1')).toBeNull();

      await repo.recordPollRun({
        orgId: 'org_1',
        trigger: 'scheduled',
        targetIds: ['svc-a'],
        packagesQueried: 12,
        advisoriesFetched: 2,
        actionableFound: 1,
        incidentsOpened: 1,
        queuedCount: 0,
        filteredDevOrUncalled: 1,
        skippedKnown: 0,
        truncated: false,
        completedAt: '2026-11-28T01:00:00.000Z',
      });
      await repo.recordPollRun({
        orgId: 'org_1',
        trigger: 'manual',
        targetIds: ['svc-a', 'svc-b'],
        packagesQueried: 20,
        advisoriesFetched: 3,
        actionableFound: 2,
        incidentsOpened: 1,
        queuedCount: 1,
        filteredDevOrUncalled: 1,
        skippedKnown: 1,
        truncated: true,
        completedAt: '2026-11-28T02:00:00.000Z',
      });

      const history = await repo.listPollRuns('org_1', 15);
      expect(history).toHaveLength(2);
      expect(history[0]).toMatchObject({
        trigger: 'manual',
        targetIds: ['svc-a', 'svc-b'],
        queuedCount: 1,
        truncated: true,
      });
      expect(repo.getLatestPollRunSync('org_1')?.id).toBe(history[0]!.id);
      expect(await repo.listPollRuns('org_2', 15)).toEqual([]);

      await repo.upsertAdvisoryAssessment({
        orgId: 'org_1',
        advisoryId: 'GHSA-1111',
        targetId: 'svc-a',
        packageName: 'axios',
        resolvedVersion: '0.21.1',
        dependencyScope: 'prod',
        reachabilityTier: 'entrypoint_reachable',
        systemImpactLevel: 'HIGH',
        systemImpactScore: 76,
        disposition: 'queued_by_impact',
        incidentId: null,
        matchedEntrypoints: ['POST /transfer'],
        hasAuthGuard: false,
        structuralSignals: ['unauthenticated_entrypoint'],
        rationale: 'Unauthenticated route calls axios',
        assessedAt: '2026-11-28T02:00:00.000Z',
      });
      await repo.upsertAdvisoryAssessment({
        orgId: 'org_1',
        advisoryId: 'GHSA-2222',
        targetId: 'svc-b',
        packageName: 'lodash',
        resolvedVersion: '4.17.11',
        dependencyScope: 'prod',
        reachabilityTier: 'entrypoint_reachable',
        systemImpactLevel: 'CRITICAL',
        systemImpactScore: 89,
        disposition: 'queued_by_impact',
        incidentId: null,
        matchedEntrypoints: ['POST /checkout'],
        hasAuthGuard: false,
        structuralSignals: ['unauthenticated_entrypoint', 'state_mutation_or_contention'],
        rationale: 'Critical state mutation route',
        assessedAt: '2026-11-28T02:00:00.000Z',
      });

      const queued = await repo.listQueuedAssessments('org_1');
      expect(queued.map((q) => [q.advisoryId, q.systemImpactScore])).toEqual([
        ['GHSA-2222', 89],
        ['GHSA-1111', 76],
      ]);
      expect(await repo.countQueuedAssessments('org_1')).toBe(2);

      // Upsert on same (orgId, advisoryId, targetId) updates in place.
      await repo.upsertAdvisoryAssessment({
        orgId: 'org_1',
        advisoryId: 'GHSA-2222',
        targetId: 'svc-b',
        packageName: 'lodash',
        resolvedVersion: '4.17.11',
        dependencyScope: 'prod',
        reachabilityTier: 'entrypoint_reachable',
        systemImpactLevel: 'CRITICAL',
        systemImpactScore: 89,
        disposition: 'incident_opened',
        incidentId: null,
        matchedEntrypoints: ['POST /checkout'],
        hasAuthGuard: false,
        structuralSignals: ['unauthenticated_entrypoint', 'state_mutation_or_contention'],
        rationale: 'Opened on drain',
        assessedAt: '2026-11-28T02:05:00.000Z',
      });
      expect(await repo.countQueuedAssessments('org_1')).toBe(1);
      const grouped = await repo.listAssessmentsByAdvisoryIds('org_1', ['GHSA-1111', 'GHSA-2222']);
      expect(grouped.get('GHSA-2222')?.[0]?.disposition).toBe('incident_opened');
    } finally {
      dbClient.close();
    }
  });
});
