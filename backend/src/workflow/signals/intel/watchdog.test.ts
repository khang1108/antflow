import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RequestContext } from '../../../core/context';
import { targetManifestSchema } from '../../../contracts/types';
import type { SecurityTargetRecord } from '../../../platform/targets/targets.repository';
import type { SecurityAdvisoryRecord } from './advisories.repository';
import { assessExposure } from './exposure';
import type { AdvisoryImportResult } from './intel.service';
import { parseOsvAdvisory } from './osv';
import type { LockedPackage, OsvHit } from './osvClient';
import { createOsvWatchdog, createOsvWatchdogJob, lockedPackagesOf } from './osvWatchdog.job';
import { createWatchdogRepository } from './watchdogConfig.repository';
import { createSecurityAdvisoriesRepository } from './advisories.repository';
import { createDatabaseClient } from '../../../db/client';
import { createContainer } from '../../../container';
import { organizations } from '../../../db/schema';
import { buildSecurityCodeGraph } from '../../../engine/code-graph';
import { createReachabilityStep } from '../../pipeline/02-reachability.step';
import { INCIDENT_TRANSITIONS } from '../../incident/incidents.stateMachine';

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

  it('PyPI: poetry.lock and pinned requirements.txt match with PEP 503 names; unpinned lines ignored; PEP 440 rc matches and unparseable specs fail closed', () => {
    const t = target(
      {
        'poetry.lock': '[[package]]\nname = "PyYAML"\nversion = "5.3"\n\n[package.dependencies]\nfoo = "*"\n\n[[package]]\nname = "idna"\nversion = "3.7"\n',
        'requirements.txt': '# pins\nRequests[socks]==2.19.1 ; python_version > "3"\nflask>=2.0\n-r other.txt\nDjango==4.2.0rc1\nbadpkg==1.0.0!weird\n',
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
    expect(assessExposure(advisory('PyPI', 'django', '4.2.1'), t.manifest, t.targetRoot)).toMatchObject({
      affected: true,
      resolvedVersion: '4.2.0rc1',
      lockfilePath: 'requirements.txt',
    });
    expect(() => assessExposure(advisory('PyPI', 'badpkg', '2.0.0'), t.manifest, t.targetRoot)).toThrow(/non-semver/);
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

describe('Contextual Watchdog v2 — advisories refresh, priority ranking, filtering, queue drain, and restart hydration', () => {
  it('refreshes existing advisory aliases/severity/rawPayload when upstream modified or payload changes', async () => {
    const dbClient = createDatabaseClient(':memory:');
    try {
      await dbClient.db.insert(organizations).values({
        id: 'org_1',
        name: 'Org 1',
        createdAt: '2026-11-28T00:00:00Z',
        updatedAt: '2026-11-28T00:00:00Z',
      });
      const advisoriesRepo = createSecurityAdvisoriesRepository(dbClient);
      const ctx: RequestContext = { orgId: 'org_1', actorId: 'usr_1', correlationId: 'c_refresh' };

      const v1Raw = {
        id: 'GHSA-refresh-1',
        aliases: [],
        modified: '2026-11-20T00:00:00Z',
        published: '2026-11-20T00:00:00Z',
        database_specific: { severity: 'LOW' },
        affected: [{ package: { ecosystem: 'npm', name: 'lodash' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '4.17.21' }] }] }],
      };
      const first = await advisoriesRepo.upsertReceived(ctx, {
        core: parseOsvAdvisory(v1Raw),
        rawPayloadJson: JSON.stringify(v1Raw),
        nowIso: '2026-11-28T00:00:00Z',
      });
      expect(first.created).toBe(true);
      expect(first.record.severity).toBe('LOW');

      // Newer modified timestamp refreshes aliases, severity, and rawPayloadJson.
      const v2Raw = {
        ...v1Raw,
        aliases: ['CVE-2026-4242'],
        modified: '2026-11-25T00:00:00Z',
        database_specific: { severity: 'HIGH' },
      };
      const second = await advisoriesRepo.upsertReceived(ctx, {
        core: parseOsvAdvisory(v2Raw),
        rawPayloadJson: JSON.stringify(v2Raw),
        nowIso: '2026-11-28T01:00:00Z',
      });
      expect(second.created).toBe(false);
      expect(second.record.severity).toBe('HIGH');
      expect(second.record.aliases).toEqual(['CVE-2026-4242']);
      expect(second.record.rawPayloadJson).toBe(JSON.stringify(v2Raw));

      // Older modified timestamp must not downgrade a fresher stored record.
      const staleRaw = {
        ...v1Raw,
        modified: '2026-11-18T00:00:00Z',
        database_specific: { severity: 'LOW' },
      };
      const third = await advisoriesRepo.upsertReceived(ctx, {
        core: parseOsvAdvisory(staleRaw),
        rawPayloadJson: JSON.stringify(staleRaw),
        nowIso: '2026-11-28T02:00:00Z',
      });
      expect(third.record.severity).toBe('HIGH');
      expect(third.record.aliases).toEqual(['CVE-2026-4242']);
    } finally {
      dbClient.close();
    }
  });

  it('filters dev/uncalled CRITICAL CVEs, ranks unscored unauth stateful sink above guarded HIGH, drains queued items, and hydrates lastTick across restart', async () => {
    const fixturesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-ctx-watchdog-'));
    tempDirs.push(fixturesRoot);
    const targetDir = path.join(fixturesRoot, 'svc-ctx');
    mkdirSync(path.join(targetDir, 'src'), { recursive: true });
    writeFileSync(
      path.join(targetDir, 'package-lock.json'),
      JSON.stringify({
        lockfileVersion: 3,
        packages: {
          '': {
            name: 'svc-ctx',
            dependencies: { axios: '^0.21.1', lodash: '^4.17.11', minimist: '^1.2.5' },
            devDependencies: { jest: '^29.0.0' },
          },
          'node_modules/axios': { version: '0.21.1' },
          'node_modules/lodash': { version: '4.17.11' },
          'node_modules/minimist': { version: '1.2.5' },
          'node_modules/jest': { version: '29.0.0', dev: true },
        },
      }),
    );
    writeFileSync(
      path.join(targetDir, 'src', 'app.ts'),
      [
        "import axios from 'axios';",
        "import _ from 'lodash';",
        'const requireAuth = (_req: unknown, _res: unknown, next: () => void) => next();',
        'const store = new Map<string, number>();',
        'export function registerRoutes(app: { post: Function; get: Function }) {',
        '  app.post("/transfers", async (req: { body: unknown }) => {',
        '    const prev = store.get("k") ?? 0;',
        '    await axios.post("https://upstream.example/tx", req.body);',
        '    store.set("k", prev + 1);',
        '    return { ok: true };',
        '  });',
        '  app.get("/report", requireAuth, () => _.merge({}, { ok: true }));',
        '}',
        '',
      ].join('\n'),
    );

    const dbClient = createDatabaseClient(':memory:');
    try {
      await dbClient.db.insert(organizations).values({
        id: 'org_1',
        name: 'Ctx Org',
        createdAt: '2026-11-28T00:00:00Z',
        updatedAt: '2026-11-28T00:00:00Z',
      });
      // Incidents are mocked in this test without inserting rows into security_incidents.
      dbClient.raw.exec('PRAGMA foreign_keys = OFF;');
      const advisoriesRepo = createSecurityAdvisoriesRepository(dbClient);
      const watchdogRepo = createWatchdogRepository(dbClient);
      const manifest = targetManifestSchema.parse({
        targetId: 'svc-ctx',
        displayName: 'Contextual Service',
        repoRef: 'https://github.com/acme/svc-ctx.git',
        runtime: { language: 'node_ts', startCommand: 'npm start', testCommand: 'npm test' },
        dependencyManifests: [{ ecosystem: 'npm', lockfilePath: 'package-lock.json' }],
      });
      const target = {
        orgId: 'org_1',
        targetId: 'svc-ctx',
        ownerPrincipalId: 'usr_1',
        manifest,
      } as unknown as SecurityTargetRecord;

      const incidents: Array<{ id: string; targetId: string; advisoryId: string | null }> = [];
      const osvRecords: Record<string, unknown> = {
        'GHSA-dev-crit': {
          id: 'GHSA-dev-crit',
          summary: 'CRITICAL dev-only test runner issue',
          published: '2026-11-20T00:00:00Z',
          severity: [{ type: 'CVSS_V3', score: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' }],
          affected: [{ package: { ecosystem: 'npm', name: 'jest' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '29.5.0' }] }] }],
        },
        'GHSA-uncalled-crit': {
          id: 'GHSA-uncalled-crit',
          summary: 'CRITICAL uncalled prod dependency',
          published: '2026-11-20T00:00:00Z',
          severity: [{ type: 'CVSS_V3', score: 'CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H' }],
          affected: [{ package: { ecosystem: 'npm', name: 'minimist' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '1.2.8' }] }] }],
        },
        'GHSA-guarded-high': {
          id: 'GHSA-guarded-high',
          summary: 'HIGH advisory on guarded GET route',
          published: '2026-11-20T00:00:00Z',
          database_specific: { severity: 'HIGH' },
          affected: [{ package: { ecosystem: 'npm', name: 'lodash' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '4.17.21' }] }] }],
        },
        'GHSA-unauth-unscored': {
          id: 'GHSA-unauth-unscored',
          summary: 'Unscored SSRF in axios on unauthenticated stateful POST route',
          published: '2026-11-20T00:00:00Z',
          severity: [],
          affected: [{ package: { ecosystem: 'npm', name: 'axios' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '1.6.0' }] }] }],
        },
      };

      const openedAdvisories: string[] = [];
      let tickTime = Date.parse('2026-11-28T03:00:00.000Z');
      const osvMock = {
        queryBatch: vi.fn(async () => [
          { vulnId: 'GHSA-dev-crit', modified: null, packageIndexes: [0] },
          { vulnId: 'GHSA-uncalled-crit', modified: null, packageIndexes: [0] },
          { vulnId: 'GHSA-guarded-high', modified: null, packageIndexes: [0] },
          { vulnId: 'GHSA-unauth-unscored', modified: null, packageIndexes: [0] },
        ]),
        getVuln: vi.fn(async (id: string) => osvRecords[id]),
      };
      const fakeIntel = {
        importAdvisory: vi.fn(async (_ctx: RequestContext, raw: unknown, opts?: { allowUnscoredFallback?: boolean }) => {
          const core = parseOsvAdvisory(raw, opts?.allowUnscoredFallback ? { fallbackSeverity: 'MEDIUM' } : undefined);
          const incId = `inc_${openedAdvisories.length + 1}`;
          openedAdvisories.push(core.advisoryId);
          incidents.push({ id: incId, targetId: 'svc-ctx', advisoryId: core.advisoryId });
          await advisoriesRepo.updateStatus('org_1', core.advisoryId, 'incident_opened');
          return {
            advisory: { ...(await advisoriesRepo.getByAdvisoryId('org_1', core.advisoryId))! },
            createdNew: false,
            results: [{ targetId: 'svc-ctx', outcome: 'incident_opened' as const, incidentId: incId, resolvedVersion: '0.21.1' }],
          };
        }),
      };

      const resolveTargetContext = async (_orgId: string, tgt: SecurityTargetRecord, targetRoot: string) => ({
        targetId: tgt.targetId,
        targetRoot,
        manifest: tgt.manifest,
        graph: buildSecurityCodeGraph({ workspaceRoot: targetRoot, targetId: tgt.targetId, auditScope: 'full_service' }),
      });

      const job = createOsvWatchdogJob({
        targets: { listAll: async () => [target], listByOrg: async () => [target] },
        advisories: advisoriesRepo,
        incidents: { list: async () => [...incidents] },
        intel: fakeIntel,
        osv: osvMock,
        clock: { now: () => new Date(tickTime) },
        fixturesRoot,
        budget: { maxPackages: 500, maxAdvisories: 50, maxNewIncidents: 1 },
        watchdogRepo,
        resolveTargetContext,
      });

      // Tick 1: dev + uncalled filtered; unscored unauthenticated stateful axios beats guarded HIGH lodash!
      const tick1 = await job.tickForOrg('org_1', { trigger: 'manual' });
      expect(tick1).toMatchObject({
        incidentsOpened: 1,
        queuedCount: 1,
        filteredCount: 2,
        truncated: true,
      });
      expect(openedAdvisories).toEqual(['GHSA-unauth-unscored']);

      const assessmentsAfter1 = await watchdogRepo.listAdvisoryAssessments('org_1');
      expect(assessmentsAfter1.find((a) => a.advisoryId === 'GHSA-dev-crit')?.disposition).toBe('filtered_dev_only');
      expect(assessmentsAfter1.find((a) => a.advisoryId === 'GHSA-uncalled-crit')?.disposition).toBe('filtered_uncalled');
      expect(assessmentsAfter1.find((a) => a.advisoryId === 'GHSA-guarded-high')?.disposition).toBe('queued_by_impact');
      expect(assessmentsAfter1.find((a) => a.advisoryId === 'GHSA-unauth-unscored')?.disposition).toBe('incident_opened');
      expect((await advisoriesRepo.getByAdvisoryId('org_1', 'GHSA-dev-crit'))?.status).toBe('not_affected');
      expect((await advisoriesRepo.getByAdvisoryId('org_1', 'GHSA-uncalled-crit'))?.status).toBe('not_affected');

      // Tick 2: queued GHSA-guarded-high drains automatically even if OSV returns 0 new hits!
      tickTime += 60_000;
      osvMock.queryBatch.mockResolvedValueOnce([]);
      const tick2 = await job.tickForOrg('org_1', { trigger: 'scheduled' });
      expect(tick2.incidentsOpened).toBe(1);
      expect(tick2.queuedCount).toBe(0);
      expect(openedAdvisories).toEqual(['GHSA-unauth-unscored', 'GHSA-guarded-high']);
      expect(await watchdogRepo.countQueuedAssessments('org_1')).toBe(0);

      // Restart hydration: a fresh job with empty in-memory cache hydrates lastTick from watchdog_poll_runs!
      const restartedJob = createOsvWatchdogJob({
        targets: { listAll: async () => [target], listByOrg: async () => [target] },
        advisories: advisoriesRepo,
        incidents: { list: async () => [...incidents] },
        intel: fakeIntel,
        osv: osvMock,
        clock: { now: () => new Date(tickTime) },
        fixturesRoot,
        watchdogRepo,
        resolveTargetContext,
      });
      const hydratedStatus = restartedJob.status('org_1');
      expect(hydratedStatus.lastTick).toMatchObject({
        incidentsOpened: 1,
        queuedCount: 0,
        completedAt: new Date(tickTime).toISOString(),
      });
    } finally {
      dbClient.close();
    }
  });

  it('IntelService: supports allowUnscoredFallback=true and enriches listAdvisories with summary, fixedVersions, cvss, and assessments', async () => {
    const fixturesRoot = mkdtempSync(path.join(tmpdir(), 'antflow-intel-enrich-'));
    tempDirs.push(fixturesRoot);
    mkdirSync(path.join(fixturesRoot, 'svc-e'));
    writeFileSync(
      path.join(fixturesRoot, 'svc-e', 'package-lock.json'),
      JSON.stringify({ lockfileVersion: 3, packages: { 'node_modules/lodash': { version: '4.17.11' } } }),
    );
    const container = createContainer({ dbPath: ':memory:', fixturesRoot });
    try {
      const signed = await container.services.auth.signUp(
        {
          orgName: 'Enrich Org',
          email: 'enrich@org.test',
          displayName: 'Enrich Admin',
          password: 'Password123!',
        },
        { correlationId: 'c_e' },
      );
      const ctx: RequestContext = {
        orgId: signed.session.organization.id,
        actorId: signed.session.principal.id,
        correlationId: 'c_e',
      };
      const manifest = targetManifestSchema.parse({
        targetId: 'svc-e',
        displayName: 'Svc E',
        repoRef: 'https://github.com/acme/svc-e.git',
        runtime: { language: 'node_ts', startCommand: 'node index.js', testCommand: 'npm test' },
        dependencyManifests: [{ ecosystem: 'npm', lockfilePath: 'package-lock.json' }],
      });
      await container.repositories.securityTargets.create(ctx, {
        manifest,
        ownerPrincipalId: ctx.actorId,
        nowIso: '2026-11-28T04:00:00Z',
      });

      const unscoredRaw = {
        id: 'GHSA-unscored-e',
        summary: 'Unscored prototype pollution',
        published: '2026-11-20T00:00:00Z',
        severity: [],
        affected: [{ package: { ecosystem: 'npm', name: 'lodash' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '4.17.21' }] }] }],
      };

      // Default import still rejects unscored OSV records.
      await expect(container.services.intel.importAdvisory(ctx, unscoredRaw)).rejects.toThrow(
        /severity cannot be determined/i,
      );

      // allowUnscoredFallback: true parses as MEDIUM and persists contextual assessment.
      const res = await container.services.intel.importAdvisory(ctx, unscoredRaw, {
        allowUnscoredFallback: true,
      });
      expect(res.advisory.severity).toBe('MEDIUM');
      expect(res.results[0]).toMatchObject({ targetId: 'svc-e', outcome: 'incident_opened' });
      const openedIncidentId = (res.results[0] as { incidentId: string }).incidentId;

      const listed = await container.services.intel.listAdvisories(ctx);
      expect(listed).toHaveLength(1);
      expect(listed[0]).toMatchObject({
        advisoryId: 'GHSA-unscored-e',
        summary: 'Unscored prototype pollution',
        fixedVersions: ['4.17.21'],
        cvss: null,
        maxSystemImpactLevel: 'MEDIUM',
      });
      expect(listed[0]!.assessments).toHaveLength(1);
      expect(listed[0]!.assessments[0]).toMatchObject({
        targetId: 'svc-e',
        packageName: 'lodash',
        resolvedVersion: '4.17.11',
        reachabilityTier: 'ungraphable_prod_dep',
        disposition: 'incident_opened',
        incidentId: openedIncidentId,
      });
    } finally {
      await container.close();
    }
  });
});
