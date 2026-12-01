import { describe, expect, it, vi } from 'vitest';
import type { TargetManifest } from '../../../contracts/types';
import type { SandboxExecutor } from '../../../engine/sandbox/dockerSandbox';
import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import { assertFixTargetMember } from '../../harness/engagement/fixTargetSelection';
import { runPatchVerification, verdictFromChecks, type PatchJudgeRuling, type VerificationRepo } from './patchVerification';

const COMMIT = 'c'.repeat(40);
const DIFF = 'd'.repeat(64);

function repo(overrides: Partial<VerificationRepo> = {}): VerificationRepo {
  return {
    headSha: async () => COMMIT,
    currentDiffSha256: async () => DIFF,
    changedExistingTests: async () => [],
    testHarnessChanged: async () => false,
    diffFiles: async () => [],
    ...overrides,
  };
}

function run(options: { testExit: number; judge: PatchJudgeRuling; repo?: VerificationRepo }) {
  const judge = vi.fn(async () => options.judge);
  const sandbox = {
    run: async () => ({ exitCode: options.testExit, stdout: '', stderr: '', timedOut: false, durationMs: 1, isolated: true }),
  } as unknown as SandboxExecutor;
  const manifest = { runtime: { testCommand: 'npm test' }, dependencyManifests: [] } as unknown as TargetManifest;
  return {
    judge,
    result: runPatchVerification({
      finding: { incidentId: 'inc_1', findingId: 'fnd_1' },
      commitSha: COMMIT,
      diffSha256: DIFF,
      manifest,
      sandbox,
      appRoot: '/tmp/none',
      redactor: createSecretRedactor(),
      repo: options.repo ?? repo(),
      clock: { now: () => new Date('2026-12-01T00:00:00Z') },
      judge,
    }),
  };
}

const FIXED: PatchJudgeRuling = { sessionId: 'js_1', verdict: 'fixed', reasoning: 'ok', verifiedOn: [] };

describe('§9 patch verification', () => {
  it('verified only for exactly one passed result per check (tests, judge_fixed, integrity)', () => {
    const ok = (id: string) => ({ id, passed: true, detail: 'ok' });
    expect(verdictFromChecks([ok('tests'), ok('judge_fixed'), ok('integrity')])).toBe('verified');
    expect(verdictFromChecks([ok('tests'), ok('integrity')])).toBe('rejected');
    expect(verdictFromChecks([ok('tests'), ok('tests'), ok('integrity')])).toBe('rejected');
    expect(verdictFromChecks([ok('G1'), ok('judge_fixed'), ok('integrity')])).toBe('rejected');
    expect(verdictFromChecks([ok('tests'), { id: 'judge_fixed', passed: false, detail: '' }, ok('integrity')])).toBe('rejected');
  });

  it('the judge never runs when the fix repo tests fail', async () => {
    const { judge, result } = run({ testExit: 1, judge: FIXED });
    const outcome = await result;
    expect(judge).not.toHaveBeenCalled();
    expect(outcome.verdict).toBe('rejected');
    expect(outcome.report.judgeSessionId).toBeNull();
  });

  it('anything but a judge `fixed` rejects, and a verified report names the judge session', async () => {
    const notFixed = await run({ testExit: 0, judge: { ...FIXED, verdict: 'needs_more_evidence' } }).result;
    expect(notFixed.verdict).toBe('rejected');
    const fixed = await run({ testExit: 0, judge: FIXED }).result;
    expect(fixed.verdict).toBe('verified');
    expect(fixed.report.judgeSessionId).toBe('js_1');
  });

  it('a diff that changed after grading, or a touched pre-existing test, rejects', async () => {
    const drift = await run({ testExit: 0, judge: FIXED, repo: repo({ currentDiffSha256: async () => 'e'.repeat(64) }) }).result;
    expect(drift.verdict).toBe('rejected');
    const tests = await run({ testExit: 0, judge: FIXED, repo: repo({ changedExistingTests: async () => ['a.test.ts'] }) }).result;
    expect(tests.verdict).toBe('rejected');
  });
});

describe('§14.8 fix target', () => {
  it('must be a member of the finding system', () => {
    const members = [
      { targetId: 'edge', exposure: 'public' as const },
      { targetId: 'ledger', exposure: 'internal' as const },
    ];
    expect(assertFixTargetMember('ledger', members)).toBe('ledger');
    expect(() => assertFixTargetMember('billing', members)).toThrow(/not a member/);
  });
});
