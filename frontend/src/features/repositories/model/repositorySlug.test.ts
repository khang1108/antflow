

import { describe, expect, it } from 'vitest';

import {
  deriveSlugFromGitUrl
} from '@/features/repositories/repositories.utils';

describe('repositories.utils & CI/CD pipeline contracts', () => {

  it('derives clean kebab-case slugs from Git HTTPS and SSH URLs', () => {
    expect(deriveSlugFromGitUrl('https://github.com/acme/wallet-ledger-svc.git')).toBe(
      'wallet-ledger-svc',
    );
    expect(deriveSlugFromGitUrl('https://github.com/acme/My_Billing.API/')).toBe(
      'my-billing-api',
    );
    expect(deriveSlugFromGitUrl('git@github.com:momo-sec/docflow_vault.git')).toBe(
      'docflow-vault',
    );
    expect(deriveSlugFromGitUrl('   ')).toBe('');
  });
});
