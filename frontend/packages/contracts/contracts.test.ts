import { describe, expect, it } from 'vitest';
import {
  approvalDecisionInputSchema,
  runtimeDiagnosticsSchema,
} from './index';

describe('Contract Zod schemas', () => {
  it('validates approval decisions and rejects the consumed state', () => {
    expect(
      approvalDecisionInputSchema.safeParse({
        approvalId: 'ap-401',
        decision: 'approved',
      }).success,
    ).toBe(true);

    expect(
      approvalDecisionInputSchema.safeParse({
        approvalId: 'ap-401',
        decision: 'consumed',
      }).success,
    ).toBe(false);
  });

  it('validates runtimeDiagnosticsSchema', () => {
    const parsed = runtimeDiagnosticsSchema.parse({
      mode: 'electron',
      platform: 'linux',
      appVersion: '0.2.0',
      persistenceMode: 'demo_local_storage',
      codexStatus: 'not_connected',
      githubStatus: 'not_connected',
    });
    expect(parsed.codexStatus).toBe('not_connected');
  });
});
