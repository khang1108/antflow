import { describe, expect, it } from 'vitest';
import type { Clock } from '../../../core/security/ports';
import type { AdvisoryDigest, ExposureReport, VariantScenario, VerificationCheckId } from '../../../contracts/incident';
import {
  runEngagement,
  VERIFICATION_FEEDBACK,
  type BlueContext,
  type CandidateWorkspace,
  type EngagementDeps,
  type EngagementFinding,
  type PatchVerifier,
  type RedContext,
} from './engagementLoop';

/**
 * Design §9 invariants of the Red <-> Blue loop: a candidate is ready only on the verifier's
 * `verified` (tests + judge `fixed` + integrity); Blue never sees the judge's variants or reasoning
 * nor Red's free text; Red never sees the plan; anti-reward-hacking guards run before grading.
 */

const DIGEST: AdvisoryDigest = {
  advisoryId: 'GHSA-jf85-cpcp-j695',
  aliases: ['CVE-2019-10744'],
  ecosystem: 'npm',
  package: 'lodash',
  affectedRanges: ['<4.17.12'],
  fixedVersions: ['4.17.12'],
  vulnerableSymbols: ['defaultsDeep'],
  symbolsVerified: true,
  vulnClass: 'prototype_pollution',
  severity: 'CRITICAL',
  publishedAt: '2019-07-26T00:00:00.000Z',
  summary: 'Prototype pollution in lodash defaultsDeep',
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
      callSite: 'src/routes/preferences.ts:12',
      filesInPath: ['src/routes/preferences.ts'],
    },
  ],
  businessFunctions: ['account preferences'],
};

const ORIGINAL: VariantScenario = {
  id: 'red-round0-exploit',
  description: 'Round 0 exploit',
  requests: [
    {
      method: 'PATCH',
      path: '/me/preferences',
      headers: { 'content-type': 'application/json' },
      body: '{"constructor":{"prototype":{"isPremium":true}}}',
    },
  ],
};

const RED_REASONING = 'RED_REASONING_MARKER: I think the patch only filters top-level keys';
const RED_LLM_VARIANT: VariantScenario = {
  id: 'red-llm-nested-language',
  description: RED_REASONING,
  requests: [
    {
      method: 'PATCH',
      path: '/me/preferences',
      headers: { 'content-type': 'application/json' },
      body: '{"language":{"constructor":{"prototype":{"isPremium":true}}}}',
    },
  ],
};

const BLUE_PLAN_MARKER = 'BLUE_PLAN_MARKER: strip constructor keys before defaultsDeep';

const FINDING: EngagementFinding = {
  incidentId: 'inc_1',
  findingId: 'fnd_1',
  findingKey: 'prototype_pollution-1',
  vulnClass: 'prototype_pollution',
  subject: { kind: 'advisory', digest: DIGEST, exposure: EXPOSURE },
  originalExploit: ORIGINAL,
};

const clock: Clock = { now: () => new Date('2026-12-01T00:00:00.000Z') };

type VerifyResult = Awaited<ReturnType<PatchVerifier['verify']>>;

function harness(options: {
  verdicts: VerifyResult[];
  touchedTests?: string[];
  sameDiffEveryRound?: boolean;
}) {
  const blueContexts: BlueContext[] = [];
  const redContexts: RedContext[] = [];
  const verifyCalls: Array<{ round: number; redScenarios: readonly VariantScenario[] }> = [];
  let round = 0;
  const workspace: CandidateWorkspace = {
    commitRound: async (r) => {
      round = r;
      return { commitSha: `${String(r).padStart(2, '0')}`.padEnd(40, 'c') };
    },
    diffSha256: async () => (options.sameDiffEveryRound ? 'd'.repeat(64) : String(round).repeat(64).slice(0, 64)),
    changedFiles: async () => ['src/routes/preferences.ts'],
    modifiedExistingTests: async () => options.touchedTests ?? [],
    discardUncommitted: async () => undefined,
    resetTo: async () => undefined,
  };
  const deps: EngagementDeps = {
    blue: {
      patch: async ({ context }) => {
        blueContexts.push(structuredClone(context));
        return {
          kind: 'patched',
          plan: { findingId: FINDING.findingKey, round: 1, strategy: 'code_mitigation', filesToChange: ['src/routes/preferences.ts'], risks: [BLUE_PLAN_MARKER] },
          declaredChangeKind: 'stateless',
        };
      },
    },
    red: {
      variants: async ({ context }) => {
        redContexts.push(structuredClone(context));
        return [RED_LLM_VARIANT];
      },
    },
    workspace,
    recorder: { emit: async () => undefined, recordRound: async () => undefined },
    verifier: {
      verify: async (input) => {
        verifyCalls.push({ round: input.round, redScenarios: input.redScenarios });
        return options.verdicts.shift() ?? { verdict: 'rejected', failedChecks: ['judge_fixed'], judgeVerdict: 'not_fixed' };
      },
    },
    clock,
  };
  return { deps, blueContexts, redContexts, verifyCalls };
}

const rejected = (failed: VerificationCheckId[], judgeVerdict: string | null): VerifyResult => ({ verdict: 'rejected', failedChecks: failed, judgeVerdict });
const VERIFIED: VerifyResult = { verdict: 'verified', failedChecks: [], judgeVerdict: 'fixed' };

describe('§9 engagement loop', () => {
  it('is candidate_ready only when the verifier says verified, and hands the judge Red\'s variants', async () => {
    const h = harness({ verdicts: [rejected(['judge_fixed'], 'not_fixed'), VERIFIED] });
    const outcome = await runEngagement(FINDING, h.deps);
    expect(outcome.outcome).toBe('candidate_ready');
    expect(h.verifyCalls.map((c) => c.round)).toEqual([1, 2]);
    expect(h.verifyCalls[0]!.redScenarios.map((s) => s.requests[0]!.body)).toEqual([RED_LLM_VARIANT.requests[0]!.body]);
  });

  it('after a rejection Blue learns only the failed check id with its fixed reason, never judge or Red free text', async () => {
    const h = harness({ verdicts: [rejected(['judge_fixed'], 'not_fixed'), VERIFIED] });
    await runEngagement(FINDING, h.deps);
    const second = h.blueContexts[1]!;
    expect(second.verificationFeedback).toEqual([{ checkId: 'judge_fixed', reason: VERIFICATION_FEEDBACK.judge_fixed }]);
    const serialized = JSON.stringify(h.blueContexts);
    expect(serialized).not.toContain(RED_REASONING);
    expect(serialized).not.toContain(RED_LLM_VARIANT.id);
    expect(serialized).not.toContain('not_fixed');
    // Red never sees Blue's plan.
    expect(JSON.stringify(h.redContexts)).not.toContain(BLUE_PLAN_MARKER);
  });

  it('a rejection that names no check fails closed: Blue hears every check', async () => {
    const h = harness({ verdicts: [rejected([], null), VERIFIED] });
    await runEngagement(FINDING, h.deps);
    expect(h.blueContexts[1]!.verificationFeedback?.map((f) => f.checkId)).toEqual(['tests', 'judge_fixed', 'integrity']);
  });

  it('never verified -> escalated after the round cap, with no extra round', async () => {
    const h = harness({ verdicts: [] });
    const outcome = await runEngagement(FINDING, h.deps);
    expect(outcome.outcome).toBe('escalated');
    expect(h.verifyCalls).toHaveLength(3);
  });

  it('a patch that touches a pre-existing test never reaches the verifier', async () => {
    const h = harness({ verdicts: [VERIFIED], touchedTests: ['test/preferences.test.ts'] });
    const outcome = await runEngagement(FINDING, h.deps);
    expect(outcome.outcome).toBe('escalated');
    expect(h.verifyCalls).toHaveLength(0);
  });

  it('a repeated diff is rejected before verification', async () => {
    const h = harness({ verdicts: [rejected(['tests'], null), VERIFIED, VERIFIED], sameDiffEveryRound: true });
    const outcome = await runEngagement(FINDING, h.deps);
    expect(outcome.outcome).toBe('escalated');
    expect(h.verifyCalls).toHaveLength(1);
  });
});
