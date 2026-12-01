import { describe, expect, it } from 'vitest';
import { CounterexampleRegistry } from './counterexampleRegistry';

const SHA_1 = '1'.repeat(64);
const SHA_2 = '2'.repeat(64);

describe('REQ-011 — CounterexampleRegistry & I-6 clean Blue projection', () => {
  it('REQ_011_records_entries_and_detects_attempted_diffSha256', () => {
    const registry = new CounterexampleRegistry();

    expect(registry.hasAttemptedDiff(SHA_1)).toBe(false);
    expect(registry.entries()).toEqual([]);

    const recorded = registry.record({
      round: 1,
      diffSha256: SHA_1,
      changedFiles: ['src/routes/accounts.ts'],
      strategy: 'code_mitigation',
      failureKind: 'bypassed_by_variant',
      summary: 'Middleware checked header only when query param was absent',
      failedChecks: ['G2'],
    });

    expect(recorded.diffSha256).toBe(SHA_1);
    expect(registry.hasAttemptedDiff(SHA_1)).toBe(true);
    expect(registry.hasAttemptedDiff(SHA_2)).toBe(false);
    expect(registry.entries()).toHaveLength(1);
  });

  it('REQ_011_forBlue_strips_internal_strategy_and_red_or_oracle_or_held_out_leaks', () => {
    const registry = new CounterexampleRegistry();

    registry.record({
      round: 1,
      diffSha256: SHA_1,
      changedFiles: ['src/routes/accounts.ts'],
      strategy: 'internal-strategy-secret: bypass via nested json',
      failureKind: 'verification_rejected',
      summary:
        'Bypassed by red-llm-v9 and pp-held-deep-nest with oracle scriptSha256=' +
        'a'.repeat(64) +
        ' and probe {"probes":[{"path":"/debug/state"}]}',
      failedChecks: ['G3', 'G6'],
    });

    const blueView = registry.forBlue();
    expect(blueView).toHaveLength(1);
    const first = blueView[0]!;
    expect(first).toMatchObject({
      round: 1,
      diffSha256: SHA_1,
      changedFiles: ['src/routes/accounts.ts'],
      failureKind: 'verification_rejected',
      failedChecks: ['G3', 'G6'],
    });

    // Strategy must not be projected onto SanitizedCounterexample.
    expect('strategy' in first).toBe(false);
    const serialized = JSON.stringify(blueView);
    expect(serialized).not.toContain('internal-strategy-secret');
    expect(serialized).not.toContain('red-llm-v9');
    expect(serialized).not.toContain('pp-held-deep-nest');
    expect(serialized).not.toContain('a'.repeat(64));
    expect(serialized).not.toContain('/debug/state');

    // Returned array/objects must be defensive copies.
    first.changedFiles.push('mutated.ts');
    expect(registry.forBlue()[0]?.changedFiles).toEqual(['src/routes/accounts.ts']);
  });
});
