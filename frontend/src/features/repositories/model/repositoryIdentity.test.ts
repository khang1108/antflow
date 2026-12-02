

import { describe, expect, it } from 'vitest';

import {
  deriveDisplayNameFromSlug,
  deriveGithubRepoFromUrl
} from '@/features/repositories/repositories.utils';

describe('repositories.utils & CI/CD pipeline contracts', () => {

  it('derives display names and GitHub repo owner/name pairs', () => {
    expect(deriveDisplayNameFromSlug('wallet-ledger-svc')).toBe('Wallet Ledger Svc');
    expect(deriveGithubRepoFromUrl('https://github.com/momo/finledger-pay.git')).toBe(
      'momo/finledger-pay',
    );
    expect(deriveGithubRepoFromUrl('https://gitlab.internal.local/sec/core.git')).toBeUndefined();
  });
});
