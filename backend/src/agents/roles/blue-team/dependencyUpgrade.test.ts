import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import type { Clock } from '../../../core/security/ports';
import type { AdvisoryDigest, ExposureReport, FrozenImpactOracle, VariantScenario } from '../../../engine/contracts/incident';
import { attemptDependencyUpgrade, selectOfflineUpgradeTarball } from './dependencyUpgrade';
import type { TargetManifest } from '../../../engine/contracts/types';
import { runEngagement, type CandidateWorkspace, type EngagementFinding } from '../arbiter/engagementLoop';

const tempDirs: string[] = [];
afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function makeCacheDir(files: string[]): string {
  const dir = mkdtempSync(path.join(tmpdir(), 'antflow-upgrade-'));
  tempDirs.push(dir);
  mkdirSync(dir, { recursive: true });
  for (const file of files) writeFileSync(path.join(dir, file), 'tgz');
  return dir;
}

const DIGEST: AdvisoryDigest = {
  advisoryId: 'GHSA-jf85-cpcp-j695',
  aliases: ['CVE-2019-10744'],
  ecosystem: 'npm',
  package: 'lodash',
  affectedRanges: ['>=0.0.0 <4.17.12'],
  fixedVersions: ['4.17.12'],
  vulnerableSymbols: ['defaultsDeep'],
  symbolsVerified: true,
  vulnClass: 'prototype_pollution',
  severity: 'CRITICAL',
  publishedAt: '2019-07-26T00:00:00.000Z',
  summary: 'Prototype pollution in lodash',
};

const EXPOSURE: ExposureReport = {
  incidentId: 'inc_1',
  targetId: 'minibank-mobile',
  package: 'lodash',
  resolvedVersion: '4.17.11',
  lockfilePath: 'package-lock.json',
  reachablePaths: [
    {
      entrypoint: 'PATCH /me/preferences',
      guards: [],
      callSite: 'src/routes/me.ts:15',
      filesInPath: ['src/routes/me.ts'],
    },
  ],
  businessFunctions: ['preferences'],
};

const ORACLE: FrozenImpactOracle = {
  findingId: 'prototype_pollution-1',
  script: '{"combinator":"all","probes":[]}',
  scriptSha256: 'a'.repeat(64),
  cleanResult: false,
  exploitedResult: true,
  frozenAt: '2026-11-23T00:00:00.000Z',
};

const ORIGINAL: VariantScenario = {
  id: 'red-0',
  description: 'Exploit',
  requests: [{ method: 'PATCH', path: '/me/preferences', body: '{}' }],
};

const FINDING: EngagementFinding = {
  incidentId: 'inc_1',
  findingId: 'fnd_1',
  findingKey: 'prototype_pollution-1',
  vulnClass: 'prototype_pollution',
  subject: { kind: 'advisory', digest: DIGEST, exposure: EXPOSURE },
  oracle: ORACLE,
  originalExploit: ORIGINAL,
};

const clock: Clock = { now: () => new Date('2026-11-23T00:00:00.000Z') };

describe('T7: deterministic dependency upgrade', () => {
  it('picks the smallest safe same-major tarball and rejects major jumps or still-vulnerable tarballs', () => {
    const dir = makeCacheDir([
      'lodash-4.17.10.tgz',
      'lodash-4.17.11.tgz',
      'lodash-4.17.12.tgz',
      'lodash-4.17.21.tgz',
      'lodash-5.0.0.tgz',
      'other-4.17.21.tgz',
    ]);
    expect(
      selectOfflineUpgradeTarball({
        offlineCacheDir: dir,
        packageName: 'lodash',
        currentVersion: '4.17.11',
        affectedRanges: ['>=0.0.0 <4.17.12'],
        fixedVersions: ['4.17.12'],
      }),
    ).toEqual({ tarballName: 'lodash-4.17.12.tgz', toVersion: '4.17.12' });

    const onlyMajorJump = makeCacheDir(['lodash-5.0.0.tgz']);
    expect(
      selectOfflineUpgradeTarball({
        offlineCacheDir: onlyMajorJump,
        packageName: 'lodash',
        currentVersion: '4.17.11',
        affectedRanges: ['>=0.0.0 <4.17.12'],
        fixedVersions: ['4.17.12'],
      }),
    ).toBeNull();

    const scoped = makeCacheDir(['scope-pkg-1.2.5.tgz', 'scope-pkg-1.2.4.tgz']);
    expect(
      selectOfflineUpgradeTarball({
        offlineCacheDir: scoped,
        packageName: '@scope/pkg',
        currentVersion: '1.2.0',
        affectedRanges: ['<1.2.4'],
        fixedVersions: ['1.2.4'],
      }),
    ).toEqual({ tarballName: 'scope-pkg-1.2.4.tgz', toVersion: '1.2.4' });
  });

  it('completes engagement with 0 Blue/Red LLM calls when deterministic upgrade passes Trust Gate', async () => {
    let blueCalls = 0;
    let redCalls = 0;
    const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const workspace: CandidateWorkspace = {
      async commitRound() {
        return { commitSha: 'c'.repeat(40) };
      },
      async diffSha256() {
        return 'd'.repeat(64);
      },
      async changedFiles() {
        return ['package.json', 'package-lock.json'];
      },
      async modifiedExistingTests() {
        return [];
      },
      async discardUncommitted() {},
      async resetTo() {},
    };

    const outcome = await runEngagement(FINDING, {
      blue: {
        async patch() {
          blueCalls += 1;
          return { kind: 'no_patch', reason: 'should not run' };
        },
      },
      red: {
        async variants() {
          redCalls += 1;
          return [];
        },
      },
      evaluate: async () => ({ exploited: false }),
      workspace,
      recorder: {
        async emit(type, payload) {
          events.push({ type, payload });
        },
        async recordRound() {},
        async recordWinningExploit() {},
      },
      trustGate: {
        async verify() {
          return { verdict: 'verified', failedGateIds: [] };
        },
      },
      clock,
      attemptUpgrade: async () => ({
        applied: true,
        commitSha: 'c'.repeat(40),
        diffSha256: 'd'.repeat(64),
        fromVersion: '4.17.11',
        toVersion: '4.17.21',
      }),
    });

    expect(outcome).toEqual({
      outcome: 'candidate_ready',
      commitSha: 'c'.repeat(40),
      diffSha256: 'd'.repeat(64),
    });
    expect(blueCalls).toBe(0);
    expect(redCalls).toBe(0);
    expect(events.map((e) => e.type)).toEqual(['DEPENDENCY_UPGRADE_ATTEMPTED', 'ROUND_HELD']);
    expect(events[0]?.payload).toMatchObject({ applied: true, fromVersion: '4.17.11', toVersion: '4.17.21' });
  });

  it('resets the worktree and falls back to Blue Round 1 if deterministic upgrade fails Trust Gate', async () => {
    let resets = 0;
    let blueCalls = 0;
    let verifyCalls = 0;
    const events: string[] = [];
    const workspace: CandidateWorkspace = {
      async commitRound() {
        return { commitSha: 'e'.repeat(40) };
      },
      async diffSha256() {
        return 'f'.repeat(64);
      },
      async changedFiles() {
        return ['src/routes/me.ts'];
      },
      async modifiedExistingTests() {
        return [];
      },
      async discardUncommitted() {},
      async resetTo() {
        resets += 1;
      },
    };

    const outcome = await runEngagement(FINDING, {
      blue: {
        async patch({ round, context }) {
          blueCalls += 1;
          expect(context.trustGateFeedback?.map((f) => f.gateId)).toEqual(['G4']);
          return {
            kind: 'patched',
            plan: {
              findingId: FINDING.findingKey,
              round,
              strategy: 'code_mitigation',
              filesToChange: ['src/routes/me.ts'],
              risks: [],
            },
            declaredChangeKind: 'stateless',
          };
        },
      },
      red: {
        async variants() {
          return [];
        },
      },
      evaluate: async () => ({ exploited: false }),
      workspace,
      recorder: {
        async emit(type) {
          events.push(type);
        },
        async recordRound() {},
        async recordWinningExploit() {},
      },
      trustGate: {
        async verify() {
          verifyCalls += 1;
          return verifyCalls === 1
            ? { verdict: 'rejected', failedGateIds: ['G4'] }
            : { verdict: 'verified', failedGateIds: [] };
        },
      },
      clock,
      publicVariants: [],
      attemptUpgrade: async () => ({
        applied: true,
        commitSha: 'a'.repeat(40),
        diffSha256: 'b'.repeat(64),
        fromVersion: '4.17.11',
        toVersion: '4.17.21',
      }),
    });

    expect(outcome.outcome).toBe('candidate_ready');
    expect(resets).toBe(1);
    expect(blueCalls).toBe(1);
    expect(events).toContain('DEPENDENCY_UPGRADE_ATTEMPTED');
  });
});

function writePkg(dir: string, name: string, version: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version }));
}

function installedVersion(appRoot: string): string {
  return (JSON.parse(readFileSync(path.join(appRoot, 'node_modules/lodash/package.json'), 'utf-8')) as { version: string }).version;
}

/** Temp target: manifests pin lodash 4.17.11, node_modules holds 4.17.11, vendor/ holds a real 4.17.21 tarball. */
function makeTarget(): { appRoot: string; baseModulesDir: string; baseManifests: Record<string, string> } {
  const root = mkdtempSync(path.join(tmpdir(), 'antflow-upgrade-target-'));
  tempDirs.push(root);
  const appRoot = path.join(root, 'app');
  const pkgJson = `${JSON.stringify({ name: 'app', version: '1.0.0', dependencies: { lodash: '4.17.11' } }, null, 2)}\n`;
  const lock = `${JSON.stringify(
    {
      name: 'app',
      lockfileVersion: 3,
      packages: {
        '': { name: 'app', dependencies: { lodash: '4.17.11' } },
        'node_modules/lodash': {
          version: '4.17.11',
          resolved: 'https://registry.npmjs.org/lodash/-/lodash-4.17.11.tgz',
          integrity: 'sha512-old',
        },
      },
    },
    null,
    2,
  )}\n`;
  mkdirSync(appRoot, { recursive: true });
  writeFileSync(path.join(appRoot, 'package.json'), pkgJson);
  writeFileSync(path.join(appRoot, 'package-lock.json'), lock);
  writePkg(path.join(appRoot, 'node_modules/lodash'), 'lodash', '4.17.11');
  const baseModulesDir = path.join(root, 'base-node_modules');
  writePkg(path.join(baseModulesDir, 'lodash'), 'lodash', '4.17.11');
  const staging = path.join(root, 'staging');
  writePkg(path.join(staging, 'package'), 'lodash', '4.17.21');
  mkdirSync(path.join(appRoot, 'vendor'));
  execFileSync('tar', ['-czf', path.join(appRoot, 'vendor/lodash-4.17.21.tgz'), '-C', staging, 'package']);
  return { appRoot, baseModulesDir, baseManifests: { 'package.json': pkgJson, 'package-lock.json': lock } };
}

const MANIFEST = {
  offlinePackageCache: 'vendor',
  dependencyManifests: [{ ecosystem: 'npm', lockfilePath: 'package-lock.json' }],
} as unknown as TargetManifest;

describe('C1: a failed deterministic upgrade never leaves the upgraded library installed', () => {
  it('restores node_modules/<pkg> to the base version when the upgrade is rejected after install', async () => {
    const { appRoot, baseModulesDir, baseManifests } = makeTarget();
    const restoreManifests = async (): Promise<void> => {
      for (const [file, content] of Object.entries(baseManifests)) writeFileSync(path.join(appRoot, file), content);
    };
    const workspace: CandidateWorkspace = {
      async commitRound() {
        return { commitSha: 'c'.repeat(40) };
      },
      async diffSha256() {
        return 'd'.repeat(64);
      },
      async changedFiles() {
        return ['package.json', 'package-lock.json'];
      },
      // Forces a non-success path after the install.
      async modifiedExistingTests() {
        return ['tests/app.test.ts'];
      },
      discardUncommitted: restoreManifests,
      resetTo: restoreManifests,
    };

    const result = await attemptDependencyUpgrade({
      appRoot,
      advisory: DIGEST,
      manifest: MANIFEST,
      currentVersion: '4.17.11',
      workspace,
      baseModulesDir,
    });
    expect(result.applied).toBe(false);
    expect(installedVersion(appRoot)).toBe('4.17.11');
  });
});

describe('M7/I1: upgrade selection fails closed and a thrown upgrade falls back to Blue', () => {
  it('never applies without a parseable safe bound and never picks a prerelease', () => {
    const dir = makeCacheDir(['lodash-4.17.13-rc.1.tgz', 'lodash-4.17.21.tgz']);
    const base = { offlineCacheDir: dir, packageName: 'lodash', currentVersion: '4.17.11' };
    expect(selectOfflineUpgradeTarball({ ...base, affectedRanges: ['not a range'], fixedVersions: [] })).toBeNull();
    expect(
      selectOfflineUpgradeTarball({ ...base, affectedRanges: ['<4.17.12'], fixedVersions: ['4.17.12'] }),
    ).toEqual({ tarballName: 'lodash-4.17.21.tgz', toVersion: '4.17.21' });
  });

  it('a throwing attemptUpgrade resets the worktree and continues to Blue round 1', async () => {
    let resets = 0;
    let blueCalls = 0;
    const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const outcome = await runEngagement(FINDING, {
      blue: {
        async patch({ round }) {
          blueCalls += 1;
          return {
            kind: 'patched',
            plan: { findingId: FINDING.findingKey, round, strategy: 'code_mitigation', filesToChange: ['src/routes/me.ts'], risks: [] },
            declaredChangeKind: 'stateless',
          };
        },
      },
      red: {
        async variants() {
          return [];
        },
      },
      evaluate: async () => ({ exploited: false }),
      workspace: {
        async commitRound() {
          return { commitSha: 'e'.repeat(40) };
        },
        async diffSha256() {
          return 'f'.repeat(64);
        },
        async changedFiles() {
          return ['src/routes/me.ts'];
        },
        async modifiedExistingTests() {
          return [];
        },
        async discardUncommitted() {},
        async resetTo() {
          resets += 1;
        },
      },
      recorder: {
        async emit(type, payload) {
          events.push({ type, payload });
        },
        async recordRound() {},
        async recordWinningExploit() {},
      },
      trustGate: {
        async verify() {
          return { verdict: 'verified', failedGateIds: [] };
        },
      },
      clock,
      publicVariants: [],
      attemptUpgrade: async () => {
        throw new Error('git exploded token=sk-ant-secret');
      },
    });
    expect(outcome.outcome).toBe('candidate_ready');
    expect(blueCalls).toBe(1);
    expect(resets).toBe(1);
    const attempted = events.find((e) => e.type === 'DEPENDENCY_UPGRADE_ATTEMPTED');
    expect(attempted?.payload.applied).toBe(false);
    expect(JSON.stringify(attempted?.payload)).not.toContain('sk-ant-secret');
  });
});
