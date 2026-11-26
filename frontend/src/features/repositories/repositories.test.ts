import { describe, expect, it, vi } from 'vitest';
import { createSecurityApi } from '@/shared/api/securityApi';
import type { HttpClient } from '@/shared/api/httpClient';
import {
  OFFICE_FOCUS_DEPT_STORAGE_KEY,
  buildOnboardPayload,
  deriveDisplayNameFromSlug,
  deriveGithubRepoFromUrl,
  deriveSlugFromGitUrl,
  flyToOfficeDepartment,
  formatDeboardBlockers,
  isValidTargetSlug,
} from './repositories.utils';

describe('repositories.utils', () => {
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

  it('derives display names and GitHub repo owner/name pairs', () => {
    expect(deriveDisplayNameFromSlug('wallet-ledger-svc')).toBe('Wallet Ledger Svc');
    expect(deriveGithubRepoFromUrl('https://github.com/momo/finledger-pay.git')).toBe(
      'momo/finledger-pay',
    );
    expect(deriveGithubRepoFromUrl('https://gitlab.internal.local/sec/core.git')).toBeUndefined();
  });

  it('validates targetId slugs strictly', () => {
    expect(isValidTargetSlug('finledger-pay')).toBe(true);
    expect(isValidTargetSlug('svc-01')).toBe(true);
    expect(isValidTargetSlug('Bad_Slug')).toBe(false);
    expect(isValidTargetSlug('has space')).toBe(false);
    expect(isValidTargetSlug('')).toBe(false);
  });

  it('formats non-zero deboard blockers in human-readable form', () => {
    const formatted = formatDeboardBlockers({
      activeRollouts: 1,
      activeContainments: 0,
      runningAudits: 2,
      inFlightIncidents: 0,
    });
    expect(formatted).toEqual([
      { key: 'activeRollouts', label: 'Active staging canary rollout(s)', count: 1 },
      { key: 'runningAudits', label: 'Running security audit(s)', count: 2 },
    ]);
  });

  it('validates and builds payloads for all 3 onboarding modes', () => {
    const catalog = buildOnboardPayload({ mode: 'catalog', targetId: 'finledger-pay' });
    expect(catalog).toEqual({
      ok: true,
      payload: { mode: 'catalog', targetId: 'finledger-pay' },
    });

    const badGit = buildOnboardPayload({
      mode: 'git_clone',
      repoUrl: 'file:///etc/passwd',
    });
    expect(badGit.ok).toBe(false);

    const goodGit = buildOnboardPayload({
      mode: 'git_clone',
      repoUrl: 'https://github.com/acme/pay-gw.git',
      targetId: 'pay-gw',
      language: 'auto',
      startCommand: 'npm start',
    });
    expect(goodGit).toEqual({
      ok: true,
      payload: {
        mode: 'git_clone',
        repoUrl: 'https://github.com/acme/pay-gw.git',
        targetId: 'pay-gw',
        runtime: { startCommand: 'npm start' },
      },
    });

    const badManifest = buildOnboardPayload({
      mode: 'manifest_init',
      targetId: 'Invalid_ID',
      displayName: 'Test',
      repoRef: '/tmp/repo',
      language: 'node_ts',
      startCommand: 'npm start',
      testCommand: 'npm test',
    });
    expect(badManifest.ok).toBe(false);

    const goodManifest = buildOnboardPayload({
      mode: 'manifest_init',
      targetId: 'wallet-svc',
      displayName: 'Wallet Service',
      repoRef: '/repos/wallet-svc',
      language: 'python',
      startCommand: 'uvicorn app:app',
      testCommand: 'pytest',
      defaultSkillPacks: ['owasp-deep'],
    });
    expect(goodManifest).toEqual({
      ok: true,
      payload: {
        mode: 'manifest_init',
        targetId: 'wallet-svc',
        displayName: 'Wallet Service',
        repoRef: '/repos/wallet-svc',
        baseBranch: 'main',
        runtime: {
          language: 'python',
          startCommand: 'uvicorn app:app',
          testCommand: 'pytest',
          envFile: '.env.sandbox',
        },
        defaultSkillPacks: ['owasp-deep'],
      },
    });
  });

  it('calls repository lifecycle endpoints on createSecurityApi with encoded targetId', async () => {
    const client: HttpClient = {
      get: vi.fn().mockResolvedValue({}),
      post: vi.fn().mockResolvedValue({}),
      put: vi.fn().mockResolvedValue({}),
      patch: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
    };
    const api = createSecurityApi(client);

    await api.listTargetCatalog();
    expect(client.get).toHaveBeenCalledWith('/security/targets/catalog');

    await api.onboardTarget({ mode: 'catalog', targetId: 'finledger-pay' });
    expect(client.post).toHaveBeenCalledWith('/security/targets/onboard', {
      mode: 'catalog',
      targetId: 'finledger-pay',
    });

    await api.resyncTarget('wallet svc', { pullRemote: true });
    expect(client.post).toHaveBeenCalledWith('/security/targets/wallet%20svc/resync', {
      pullRemote: true,
    });

    await api.checkTargetDeboard('wallet svc');
    expect(client.get).toHaveBeenCalledWith('/security/targets/wallet%20svc/deboard-check');

    await api.deleteTarget('wallet svc');
    expect(client.delete).toHaveBeenCalledWith('/security/targets/wallet%20svc');
  });

  it('stores dept:<targetId> and switches route when flying to 3D department', () => {
    const storageMap = new Map<string, string>();
    vi.stubGlobal('sessionStorage', {
      setItem: (k: string, v: string) => storageMap.set(k, v),
      getItem: (k: string) => storageMap.get(k) ?? null,
    });
    const setRoute = vi.fn();

    flyToOfficeDepartment('finledger-pay', setRoute);

    expect(storageMap.get(OFFICE_FOCUS_DEPT_STORAGE_KEY)).toBe('dept:finledger-pay');
    expect(setRoute).toHaveBeenCalledWith('office');
    vi.unstubAllGlobals();
  });
});
