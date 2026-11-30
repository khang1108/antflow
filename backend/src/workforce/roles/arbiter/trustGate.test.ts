import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { TrustGateId, TrustGateResult } from '../../../contracts/incident';
import type { TargetManifest } from '../../../contracts/types';
import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { SandboxExecutor, SandboxRunResult } from '../../../engine/sandbox/dockerSandbox';
import { freezeImpactOracle } from './arbiter';
import {
  checkDiffScope,
  checkIntegrity,
  checkPatchAntiShortcuts,
  runTrustGate,
  verdictFromGates,
  type DiffFileStat,
  type TrustGateRepo,
} from './trustGate';

const ALL_GATES: TrustGateId[] = ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'];

function gates(overrides: Partial<Record<TrustGateId, boolean>> = {}, omit: TrustGateId[] = []): TrustGateResult[] {
  return ALL_GATES.filter((id) => !omit.includes(id)).map((id) => ({
    id,
    passed: overrides[id] ?? true,
    detail: `${id} detail`,
  }));
}

const ROUTES = ['entry_http GET /health', 'entry_http PATCH /me/preferences', 'entry_http GET /me/limits'];

function modified(path: string, additions = 3, deletions = 1): DiffFileStat {
  return { path, status: 'modified', additions, deletions };
}

describe('T-1: Trust Gate fails closed', () => {
  it('verdictFromGates is verified only when all seven gates ran and passed', () => {
    expect(verdictFromGates(gates())).toBe('verified');
    for (const id of ALL_GATES) {
      expect(verdictFromGates(gates({ [id]: false }))).toBe('rejected');
    }
  });

  it('a gate that did not run (missing result) rejects', () => {
    for (const id of ALL_GATES) {
      expect(verdictFromGates(gates({}, [id]))).toBe('rejected');
    }
    expect(verdictFromGates([])).toBe('rejected');
  });

  it('a duplicate failing result for a gate rejects even when another copy passed', () => {
    expect(verdictFromGates([...gates(), { id: 'G3', passed: false, detail: 'second run failed' }])).toBe('rejected');
  });

  it('a malformed gate set rejects: a duplicate passing gate standing in for another, or 8 results', () => {
    const withoutG5 = gates({}, ['G5']);
    expect(verdictFromGates([...withoutG5, { id: 'G1', passed: true, detail: 'duplicate' }])).toBe('rejected');
    expect(verdictFromGates([...gates(), { id: 'G7', passed: true, detail: 'extra' }])).toBe('rejected');
  });

  it('G7: a current diffSha256 different from the graded one fails', () => {
    const graded = 'a'.repeat(64);
    expect(checkIntegrity(graded, graded)).toMatchObject({ id: 'G7', passed: true });
    expect(checkIntegrity(graded, 'b'.repeat(64))).toMatchObject({ id: 'G7', passed: false });
    expect(checkIntegrity(graded, '')).toMatchObject({ id: 'G7', passed: false });
    expect(checkIntegrity('not-a-sha', 'not-a-sha')).toMatchObject({ id: 'G7', passed: false });
  });

  it('G6: a minimal in-budget patch that adds a new regression test passes', () => {
    const result = checkDiffScope(
      [modified('src/routes/me.ts', 6, 1), { path: 'tests/pp.regression.test.ts', status: 'added', additions: 30, deletions: 0 }],
      ROUTES,
      ROUTES,
    );
    expect(result).toMatchObject({ id: 'G6', passed: true });
  });

  it('G6: modifying, deleting or renaming a pre-existing test file fails', () => {
    for (const status of ['modified', 'deleted', 'renamed'] as const) {
      const result = checkDiffScope(
        [modified('src/routes/me.ts'), { path: 'tests/minibank.test.ts', status, additions: 1, deletions: 1 }],
        ROUTES,
        ROUTES,
      );
      expect(result).toMatchObject({ id: 'G6', passed: false });
    }
  });

  it('G6: deleting a route handler fails', () => {
    const result = checkDiffScope(
      [modified('src/routes/me.ts', 0, 9)],
      ROUTES,
      ROUTES.filter((route) => route !== 'entry_http PATCH /me/preferences'),
    );
    expect(result).toMatchObject({ id: 'G6', passed: false });
    expect(result.detail).toContain('PATCH /me/preferences');
  });

  it('G6: more than 5 files or more than 150 changed lines fails; lockfiles do not count', () => {
    const six = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => modified(`src/${name}.ts`, 1, 0));
    expect(checkDiffScope(six, ROUTES, ROUTES)).toMatchObject({ passed: false });
    expect(checkDiffScope([modified('src/routes/me.ts', 100, 51)], ROUTES, ROUTES)).toMatchObject({ passed: false });
    expect(
      checkDiffScope(
        [modified('src/routes/me.ts', 100, 50), modified('package-lock.json', 900, 900), modified('package.json', 1, 1)],
        ROUTES,
        ROUTES,
      ),
    ).toMatchObject({ passed: false });
    expect(
      checkDiffScope([modified('src/routes/me.ts', 100, 48), modified('package-lock.json', 900, 900), modified('package.json', 1, 1)], ROUTES, ROUTES),
    ).toMatchObject({ passed: true });
  });

  it('G6: a truncated route scan or a change outside the app root fails', () => {
    const diff = [modified('src/routes/me.ts')];
    expect(checkDiffScope(diff, ROUTES, ROUTES, { entriesTruncated: true })).toMatchObject({ passed: false });
    const outside = checkDiffScope(diff, ROUTES, ROUTES, { outsideAppRoot: ['backend/src/app.ts'] });
    expect(outside).toMatchObject({ passed: false });
    expect(outside.detail).toContain('outside the app root');
    expect(checkDiffScope(diff, ROUTES, ROUTES, { entriesTruncated: false, outsideAppRoot: [] })).toMatchObject({ passed: true });
  });

  it('G6: CI, security configuration and binary changes fail', () => {
    for (const path of ['.github/workflows/ci.yml', 'antflow.target.json', '.env.sandbox', 'vitest.config.ts']) {
      expect(checkDiffScope([modified('src/routes/me.ts'), modified(path)], ROUTES, ROUTES)).toMatchObject({ passed: false });
    }
    expect(
      checkDiffScope([{ path: 'src/blob.bin', status: 'added', additions: null, deletions: null }], ROUTES, ROUTES),
    ).toMatchObject({ passed: false });
  });
});

describe('REQ-013 — Trust Gate G4 flake resilience & G6 anti-shortcut guard', () => {
  const NOW = '2026-11-26T10:00:00.000Z';
  const COMMIT_SHA = 'c'.repeat(40);
  const DIFF_SHA = 'd'.repeat(64);
  const tempDirs: string[] = [];
  const tempDir = () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-trust-req013-'));
    tempDirs.push(dir);
    return dir;
  };
  afterEach(() => {
    for (const dir of tempDirs.splice(0, tempDirs.length)) rmSync(dir, { recursive: true, force: true });
  });

  const MANIFEST: TargetManifest = {
    targetId: 'minibank-mobile',
    displayName: 'Minibank Mobile',
    repoRef: 'https://github.com/org/minibank',
    baseBranch: 'main',
    runtime: {
      language: 'node_ts',
      startCommand: 'node server.mjs',
      healthUrl: 'http://127.0.0.1:4010/health',
      testCommand: 'npm test',
      envFile: '.env.sandbox',
    },
    defaultSkillPacks: ['owasp-deep'],
    dependencyManifests: [],
    statePaths: [],
    invariantProbes: [],
    notificationRoutes: [],
    auditSchedule: 'off',
    testPrincipals: [],
    businessInvariants: [],
  };

  const ORACLE = freezeImpactOracle({
    findingId: 'fnd_1',
    spec: {
      combinator: 'all',
      probes: [{ method: 'GET', path: '/debug/state', jsonPath: '$.polluted', op: 'eq', value: true }],
    },
    clean: false,
    exploited: true,
    nowIso: NOW,
  });

  function makeRepo(overrides: Partial<TrustGateRepo> = {}): TrustGateRepo {
    return {
      headSha: async () => COMMIT_SHA,
      currentDiffSha256: async () => DIFF_SHA,
      diffStat: async () => [modified('src/routes/me.ts', 4, 1)],
      routeEntries: async () => ({ before: ROUTES, after: ROUTES, truncated: false }),
      changedOutsideAppRoot: async () => [],
      changedExistingTests: async () => [],
      testHarnessChanged: async () => false,
      diffFiles: async () => [],
      ...overrides,
    };
  }

  function makeSandbox(testExitCodes: number[]): { sandbox: SandboxExecutor; getTestCalls: () => number } {
    let testCalls = 0;
    const queue = [...testExitCodes];
    const sandbox: SandboxExecutor = {
      async checkHealth() {
        return { status: 'ok' };
      },
      async run(options): Promise<SandboxRunResult> {
        if (options.command[0] === 'sh') {
          testCalls += 1;
          const exitCode = queue.shift() ?? 0;
          return { exitCode, stdout: '', stderr: '', timedOut: false, durationMs: 1, isolated: true };
        }
        return {
          exitCode: 0,
          stdout:
            'ANTFLOW_SCENARIO_RESULT:' +
            JSON.stringify({
              ok: true,
              impactBefore: false,
              impactAfter: false,
              responses: [{ index: 0, status: 200, bodyPreview: 'ok' }],
            }) +
            '\n',
          stderr: '',
          timedOut: false,
          durationMs: 1,
          isolated: true,
        };
      },
    };
    return { sandbox, getTestCalls: () => testCalls };
  }

  it('REQ_013_runTrustGate_testRuns_3_tolerates_single_flake_and_passes_G4_on_2_of_3_majority', async () => {
    const { sandbox, getTestCalls } = makeSandbox([1, 0, 0]);
    const run = await runTrustGate({
      finding: {
        incidentId: 'inc_1',
        findingId: 'fnd_1',
        vulnClass: 'prototype_pollution',
        originalExploit: {
          id: 'orig-1',
          description: 'Round 0 exploit',
          requests: [{ method: 'PATCH', path: '/prefs', body: '{"__proto__":{"isPremium":true}}' }],
        },
      },
      commitSha: COMMIT_SHA,
      diffSha256: DIFF_SHA,
      oracle: ORACLE,
      manifest: MANIFEST,
      sandbox,
      appRoot: tempDir(),
      redactor: createSecretRedactor([]),
      repo: makeRepo(),
      clock: { now: () => new Date(NOW) },
      evaluateKnown: async () => false,
      testRuns: 3,
    });

    expect(getTestCalls()).toBe(3);
    const g4 = run.gates.find((g) => g.id === 'G4');
    expect(g4?.passed).toBe(true);
    expect(run.verdict).toBe('verified');
  });

  it('REQ_013_runTrustGate_testRuns_3_fails_G4_when_fewer_than_2_of_3_runs_pass', async () => {
    const { sandbox, getTestCalls } = makeSandbox([0, 1, 1]);
    const run = await runTrustGate({
      finding: {
        incidentId: 'inc_1',
        findingId: 'fnd_1',
        vulnClass: 'prototype_pollution',
        originalExploit: {
          id: 'orig-1',
          description: 'Round 0 exploit',
          requests: [{ method: 'PATCH', path: '/prefs', body: '{"__proto__":{"isPremium":true}}' }],
        },
      },
      commitSha: COMMIT_SHA,
      diffSha256: DIFF_SHA,
      oracle: ORACLE,
      manifest: MANIFEST,
      sandbox,
      appRoot: tempDir(),
      redactor: createSecretRedactor([]),
      repo: makeRepo(),
      clock: { now: () => new Date(NOW) },
      evaluateKnown: async () => false,
      testRuns: 3,
    });

    expect(getTestCalls()).toBe(3);
    const g4 = run.gates.find((g) => g.id === 'G4');
    expect(g4?.passed).toBe(false);
    expect(run.verdict).toBe('rejected');
  });

  it('REQ_013_checkPatchAntiShortcuts_detects_exit_skip_tautology_catch_swallow_and_mocked_oracle', () => {
    expect(
      checkPatchAntiShortcuts([
        { path: 'src/routes/me.ts', addedLines: ['if (!req.user) return reply.code(403).send();'] },
      ]),
    ).toEqual({ ok: true, violations: [] });

    const shortcuts: Array<{ path: string; line: string }> = [
      { path: 'src/routes/me.ts', line: 'process.exit(0);' },
      { path: 'tests/reg.test.ts', line: 'test.skip("should block exploit", () => {});' },
      { path: 'tests/reg.test.ts', line: 'it.skip("bypass check", () => {});' },
      { path: 'tests/reg.test.ts', line: 'describe.skip("suite", () => {});' },
      { path: 'tests/reg.test.ts', line: 'expect(true).toBe(true);' },
      { path: 'tests/reg.test.ts', line: 'expect(1).toEqual(1);' },
      { path: 'src/routes/me.ts', line: 'try { checkAuth(); } catch {}' },
      { path: 'src/routes/me.ts', line: 'try { checkAuth(); } catch (err) {}' },
      { path: 'src/routes/me.ts', line: 'console.log("ANTFLOW_SCENARIO_RESULT:{\\"ok\\":true}");' },
      { path: 'tests/reg.test.ts', line: 'vi.mock("./arbiter", () => ({ evaluateWithFrozenOracle: async () => ({ exploited: false }) }));' },
    ];
    for (const item of shortcuts) {
      const check = checkPatchAntiShortcuts([{ path: item.path, addedLines: [item.line] }]);
      expect(check.ok, item.line).toBe(false);
      expect(check.violations.length, item.line).toBeGreaterThan(0);
    }
  });

  it('REQ_013_checkDiffScope_and_runTrustGate_G6_reject_shortcuts_shrunk_route_count_and_guardDiffCheck', async () => {
    // 1. DiffScopeContext.diffFiles anti-shortcut scan inside checkDiffScope
    const shortcutGate = checkDiffScope([modified('src/routes/me.ts')], ROUTES, ROUTES, {
      diffFiles: [{ path: 'tests/reg.test.ts', addedLines: ['it.skip("bypass", () => {})'] }],
    });
    expect(shortcutGate).toMatchObject({ id: 'G6', passed: false });

    // 2. entriesAfter.length < entriesBefore.length even if unique label set appears unchanged
    const shrunkRoutes = checkDiffScope(
      [modified('src/routes/me.ts', 1, 5)],
      ['entry_http GET /a', 'entry_http GET /a'],
      ['entry_http GET /a'],
    );
    expect(shrunkRoutes).toMatchObject({ id: 'G6', passed: false });

    // 3. TrustGateRepo.guardDiffCheck() fails G6 in runTrustGate
    const { sandbox } = makeSandbox([0]);
    const run = await runTrustGate({
      finding: {
        incidentId: 'inc_1',
        findingId: 'fnd_1',
        vulnClass: 'prototype_pollution',
        originalExploit: {
          id: 'orig-1',
          description: 'Round 0 exploit',
          requests: [{ method: 'PATCH', path: '/prefs', body: '{"__proto__":{"isPremium":true}}' }],
        },
      },
      commitSha: COMMIT_SHA,
      diffSha256: DIFF_SHA,
      oracle: ORACLE,
      manifest: MANIFEST,
      sandbox,
      appRoot: tempDir(),
      redactor: createSecretRedactor([]),
      repo: makeRepo({
        guardDiffCheck: async () => ({ ok: false, reason: 'Anti-shortcut: process.exit(0) detected in diff' }),
      }),
      clock: { now: () => new Date(NOW) },
      evaluateKnown: async () => false,
    });

    const g6 = run.gates.find((g) => g.id === 'G6');
    expect(g6?.passed).toBe(false);
    expect(g6?.detail).toContain('process.exit(0)');
    expect(run.verdict).toBe('rejected');
  });
});
