

import { describe, expect, it } from 'vitest';

import {
  isValidTargetSlug
} from '@/features/repositories/repositories.utils';

describe('repositories.utils & CI/CD pipeline contracts', () => {

  it('validates targetId slugs strictly', () => {
    expect(isValidTargetSlug('finledger-pay')).toBe(true);
    expect(isValidTargetSlug('svc-01')).toBe(true);
    expect(isValidTargetSlug('Bad_Slug')).toBe(false);
    expect(isValidTargetSlug('has space')).toBe(false);
    expect(isValidTargetSlug('')).toBe(false);
  });
});
