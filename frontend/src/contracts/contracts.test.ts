import { describe, expect, it } from 'vitest';
import { approvalDecisionInputSchema } from './index';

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

});
