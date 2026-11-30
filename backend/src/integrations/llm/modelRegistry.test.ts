import { describe, expect, it } from 'vitest';
import { classifyModelTier, pickModelForTier } from './modelRegistry';

describe('agent model_tier resolution (design §4)', () => {
  it('classifies small families as fast and everything else as frontier', () => {
    expect(classifyModelTier('claude-haiku-5-5')).toBe('fast');
    expect(classifyModelTier('us.anthropic.claude-haiku-4-5-20251001-v1:0')).toBe('fast');
    expect(classifyModelTier('gemini-2.5-flash')).toBe('fast');
    expect(classifyModelTier('gpt-5-mini')).toBe('fast');
    expect(classifyModelTier('claude-opus-5-5')).toBe('frontier');
    expect(classifyModelTier('claude-sonnet-5-5')).toBe('frontier');
  });

  it('only ever picks a model from the admin allowlist, preferring the given default', () => {
    const allowed = ['claude-opus-5-5', 'claude-haiku-5-5', 'claude-haiku-4-5'];
    expect(pickModelForTier(allowed, 'fast', ['claude-haiku-4-5'])).toBe('claude-haiku-4-5');
    expect(pickModelForTier(allowed, 'fast', ['claude-haiku-3'])).toBe('claude-haiku-5-5');
    expect(pickModelForTier(allowed, 'frontier', [null])).toBe('claude-opus-5-5');
    expect(pickModelForTier(['claude-opus-5-5'], 'fast', [])).toBeNull();
  });
});
