import { describe, expect, it } from 'vitest';
import { effectiveEffort } from './reasoningEffort';

describe('effectiveEffort (agent effort capped by the admin-pinned worker effort)', () => {
  it('never lets an agent exceed the effort an org admin pinned on its owner worker', () => {
    expect(effectiveEffort('high', 'low')).toBe('low');
    expect(effectiveEffort('max', 'medium')).toBe('medium');
  });

  it('keeps a lower requested effort under the ceiling', () => {
    expect(effectiveEffort('low', 'high')).toBe('low');
  });

  it('uses whichever side is set, and the provider default only when neither is', () => {
    expect(effectiveEffort('medium', undefined)).toBe('medium');
    expect(effectiveEffort(undefined, 'xhigh')).toBe('xhigh');
    expect(effectiveEffort(undefined, undefined)).toBeUndefined();
  });
});
