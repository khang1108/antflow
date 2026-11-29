import type { CampaignRecord } from '../model/campaignWorkspace';
import type { VerifierRecord } from '../model/campaignModels';

export const VERIFICATION_SCENARIOS = [
  'complete', 'exploration', 'missing-reset', 'failed-baseline', 'exploit-not-reproduced',
  'missing-control', 'failed-control', 'red-authored', 'invariant-not-frozen',
  'invariant-not-reviewed', 'invariant-rejected', 'invariant-usable',
] as const;
export type VerificationScenario = typeof VERIFICATION_SCENARIOS[number];

export function createVerificationSample(base: CampaignRecord, scenario: VerificationScenario, id: string): CampaignRecord {
  const candidateId = base.candidates?.[0]?.id;
  const verifiers = base.verifiers?.map((run): VerifierRecord => {
    if (run.candidateId !== candidateId) return run;
    const oracle = run.oracle;
    return {
      ...run,
      instance: scenario === 'exploration' ? 'exploration' : run.instance,
      reset: scenario === 'missing-reset' ? undefined : run.reset,
      checks: run.checks.filter((check) => scenario !== 'missing-control' || check.kind !== 'control')
        .map((check) => ({ ...check, outcome:
          scenario === 'failed-baseline' && check.kind === 'clean' ? 'failed'
            : scenario === 'exploit-not-reproduced' && check.kind === 'exploit' ? 'false'
              : scenario === 'failed-control' && check.kind === 'control' ? 'failed' : check.outcome })),
      oracle: !oracle ? undefined : scenario === 'red-authored' ? { ...oracle, source: 'red_authored', confidence: 'lower' }
        : scenario.startsWith('invariant-') ? { ...oracle, source: 'reviewed_invariant', invariantReview:
          scenario === 'invariant-usable' ? 'usable' : scenario === 'invariant-not-frozen' ? 'not_frozen'
            : scenario === 'invariant-rejected' ? 'rejected' : 'not_reviewed' } : oracle,
    };
  });
  return { ...base, id, title: `Verification sample: ${scenario}`, target: `Sample Verification Service · ${scenario}`, verifiers };
}
