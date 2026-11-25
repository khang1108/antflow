import { describe, expect, it } from 'vitest';
import type { AutonomyLevel, TrustReport } from '../contracts/incident';
import type { AdvisoryReviewArtifact } from '../contracts/types';
import { applyGatekeeperReview, applyGatekeeperVerdict, type GatekeeperVerdict } from './gatekeeperReview';

const VERDICTS: Array<GatekeeperVerdict | null> = ['PASS_ADVISORY', 'WARN_NEEDS_ATTENTION', 'BLOCK_RECOMMENDED', null];

function report(verdict: TrustReport['verdict'], autonomyLevel: AutonomyLevel | null): TrustReport {
  return {
    incidentId: 'inc_1',
    findingId: 'fnd_1',
    diffSha256: 'a'.repeat(64),
    verdict,
    gates: (['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'] as const).map((id) => ({ id, passed: verdict === 'verified', detail: 'd' })),
    changeClass: 'stateless',
    changeClassReasons: [],
    autonomyLevel,
    autonomyReason: autonomyLevel === 2 ? 'Policy opts stateless fixes into level 2' : null,
    warnings: [],
    advisoryReview: null,
    createdAt: '2026-11-25T00:00:00.000Z',
  };
}

function review(verdict: GatekeeperVerdict): AdvisoryReviewArtifact {
  return {
    workerId: 'wrk_gk',
    workerDisplayName: 'Security Gatekeeper',
    focusPolicyRef: 'docs/momo_shieldops_spec.md#D4',
    verdict,
    findings: [],
    summaryMarkdown: 'Reviewed.',
  };
}

describe('I-5 — the Security Gatekeeper can only lower autonomy', () => {
  it('BLOCK_RECOMMENDED moves level 2 to 3; nothing else changes level 2; level 3 always stays 3', () => {
    expect(applyGatekeeperVerdict(2, 'BLOCK_RECOMMENDED')).toBe(3);
    expect(applyGatekeeperVerdict(2, 'WARN_NEEDS_ATTENTION')).toBe(2);
    expect(applyGatekeeperVerdict(2, 'PASS_ADVISORY')).toBe(2);
    expect(applyGatekeeperVerdict(2, null)).toBe(2);
    for (const verdict of VERDICTS) expect(applyGatekeeperVerdict(3, verdict)).toBe(3);
  });

  it('never raises autonomy, for every (level, verdict) pair', () => {
    for (const level of [2, 3] as const) {
      for (const verdict of VERDICTS) expect(applyGatekeeperVerdict(level, verdict)).toBeGreaterThanOrEqual(level);
    }
  });

  it('a rejected Trust Gate stays rejected with its gates and diff untouched, whatever the verdict', () => {
    for (const level of [3, null] as const) {
      const failed = report('failed', level);
      for (const verdict of ['PASS_ADVISORY', 'WARN_NEEDS_ATTENTION', 'BLOCK_RECOMMENDED'] as const) {
        const next = applyGatekeeperReview(failed, review(verdict));
        expect(next.verdict).toBe('failed');
        expect(next.gates).toEqual(failed.gates);
        expect(next.diffSha256).toBe(failed.diffSha256);
        expect(next.autonomyLevel).toBe(level);
      }
    }
  });

  it('a missing review (model down) keeps the classifier level; a block records why', () => {
    const verified = report('verified', 2);
    expect(applyGatekeeperReview(verified, null)).toMatchObject({ autonomyLevel: 2, advisoryReview: null, verdict: 'verified' });
    const blocked = applyGatekeeperReview(verified, review('BLOCK_RECOMMENDED'));
    expect(blocked).toMatchObject({ autonomyLevel: 3, verdict: 'verified', changeClass: 'stateless' });
    expect(blocked.autonomyReason).toMatch(/Gatekeeper/);
    expect(blocked.warnings).toContain('Security Gatekeeper: BLOCK_RECOMMENDED');
    expect(blocked.advisoryReview?.verdict).toBe('BLOCK_RECOMMENDED');
  });
});
