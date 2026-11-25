import { describe, expect, it } from 'vitest';
import { assertRolloutAllowed, type AssertRolloutAllowedInput } from './rolloutGuard';

const SHA = 'a'.repeat(64);
const NOW = '2026-06-01T00:00:00.000Z';

const ok = (): AssertRolloutAllowedInput => ({
  trustReport: { verdict: 'verified', autonomyLevel: 2, diffSha256: SHA, findingId: 'f1' },
  policy: { id: 'pol', status: 'active', expiresAt: '2026-07-01T00:00:00.000Z', level2Enabled: true, targetId: 'mb' },
  manifest: { targetId: 'mb', deployment: { adapter: 'local_docker', startCommand: 'node index.js', port: 3000, healthPath: '/health', businessRoutes: [] } },
  activeRollout: null,
  currentDiffSha256: SHA,
  nowIso: NOW,
});

describe('P-4 assertRolloutAllowed', () => {
  it('passes when every condition holds', () => {
    expect(() => assertRolloutAllowed(ok())).not.toThrow();
  });

  const cases: [string, (i: AssertRolloutAllowedInput) => AssertRolloutAllowedInput, RegExp][] = [
    ['no trust report', (i) => ({ ...i, trustReport: null }), /no Trust Report/],
    ['failed report', (i) => ({ ...i, trustReport: { ...i.trustReport!, verdict: 'failed' } }), /verdict is failed/],
    ['level 3', (i) => ({ ...i, trustReport: { ...i.trustReport!, autonomyLevel: 3 } }), /autonomy level is 3/],
    ['unclassified', (i) => ({ ...i, trustReport: { ...i.trustReport!, autonomyLevel: null } }), /unclassified/],
    ['diff mismatch', (i) => ({ ...i, currentDiffSha256: 'b'.repeat(64) }), /diffSha256 mismatch/],
    ['no deployment', (i) => ({ ...i, manifest: { targetId: 'mb', deployment: undefined } }), /no deployment block/],
    ['active rollout', (i) => ({ ...i, activeRollout: { id: 'ro_1' } }), /already active/],
    ['no policy', (i) => ({ ...i, policy: null }), /no autonomy policy/],
    ['revoked policy', (i) => ({ ...i, policy: { ...i.policy!, status: 'revoked' } }), /policy is revoked/],
    ['expired policy', (i) => ({ ...i, policy: { ...i.policy!, expiresAt: NOW } }), /expired/],
    ['level 2 disabled', (i) => ({ ...i, policy: { ...i.policy!, level2Enabled: false } }), /does not enable level 2/],
    ['other target policy', (i) => ({ ...i, policy: { ...i.policy!, targetId: 'other' } }), /another target/],
  ];

  it.each(cases)('rejects with a reason: %s', (_name, mutate, reason) => {
    expect(() => assertRolloutAllowed(mutate(ok()))).toThrow(reason);
  });
});
