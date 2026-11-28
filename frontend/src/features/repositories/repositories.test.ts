import { describe, expect, it, vi } from 'vitest';
import { createSecurityApi } from '@/shared/api/securityApi';
import type { HttpClient } from '@/shared/api/httpClient';
import {
  OFFICE_FOCUS_DEPT_EVENT,
  OFFICE_FOCUS_DEPT_STORAGE_KEY,
  OPEN_REPO_ONBOARDING_EVENT,
  buildOnboardPayload,
  buildStarterPipelineYaml,
  buildUpdateConfigPayload,
  deriveDisplayNameFromSlug,
  deriveGithubRepoFromUrl,
  deriveSlugFromGitUrl,
  flyToOfficeDepartment,
  formatDeboardBlockers,
  formatEcosystemLabel,
  formatTargetStackSummary,
  isValidTargetSlug,
  openRepoConfigModal,
  openRepoOnboardingModal,
  validatePipelineYamlBasic,
  type OfficeFocusDeptDetail,
  type OpenRepoModalDetail,
} from './repositories.utils';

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

  it('generates unified polyglot-ready starter CI/CD YAML templates and formats multi-ecosystem labels', () => {
    const starterYaml = buildStarterPipelineYaml('MoPay Checkout');
    expect(starterYaml).toContain('name: "MoPay Checkout"');
    expect(starterYaml).toContain('language: auto');
    expect(starterYaml).toContain('# image: antflow-sandbox:latest');
    expect(validatePipelineYamlBasic(starterYaml)).toBeNull();

    expect(formatEcosystemLabel('go')).toBe('Go');
    expect(formatEcosystemLabel('rust')).toBe('Rust');
    expect(formatTargetStackSummary('node_ts', ['node_ts', 'python'])).toBe(
      'Node.js / TS + Python',
    );
    expect(formatTargetStackSummary('other', ['go'])).toBe('Go');

    expect(validatePipelineYamlBasic('')).toMatch(/required/i);
    expect(validatePipelineYamlBasic('version: 1\n\tbad: tab\n')).toMatch(/spaces instead of tabs/i);
    expect(validatePipelineYamlBasic('version: 1\nservice:\n  name: X\n')).toMatch(/run:/);
  });

  it('validates and builds CI/CD onboard and update payloads cleanly', () => {
    const badUrl = buildOnboardPayload({
      repoUrl: 'file:///etc/passwd',
    });
    expect(badUrl.ok).toBe(false);

    const yaml = buildStarterPipelineYaml('Pay Gateway');
    const goodOnboard = buildOnboardPayload({
      repoUrl: 'https://github.com/mopay-org/pay-gw.git',
      targetId: 'pay-gw',
      baseBranch: '   ',
      pipelineYaml: yaml,
      envText: 'PORT=3001\nJWT_SECRET=test_secret_123456\n',
    });
    expect(goodOnboard.ok).toBe(true);
    if (goodOnboard.ok) {
      expect(goodOnboard.payload).toEqual({
        repoUrl: 'https://github.com/mopay-org/pay-gw.git',
        targetId: 'pay-gw',
        pipelineYaml: yaml,
        envText: 'PORT=3001\nJWT_SECRET=test_secret_123456',
      });
      expect('baseBranch' in goodOnboard.payload).toBe(false);
    }

    const updateRes = buildUpdateConfigPayload({
      displayName: 'Pay Gateway Prod',
      baseBranch: 'main',
      pipelineYaml: yaml,
      clearEnv: true,
    });
    expect(updateRes).toEqual({
      ok: true,
      payload: {
        displayName: 'Pay Gateway Prod',
        baseBranch: 'main',
        pipelineYaml: yaml,
        clearEnv: true,
      },
    });
  });

  it('calls CI/CD repository lifecycle endpoints on createSecurityApi with encoded targetId', async () => {
    const client: HttpClient = {
      get: vi.fn().mockResolvedValue({}),
      post: vi.fn().mockResolvedValue({}),
      put: vi.fn().mockResolvedValue({}),
      patch: vi.fn().mockResolvedValue({}),
      delete: vi.fn().mockResolvedValue({}),
    };
    const api = createSecurityApi(client);

    await api.onboardTarget({
      repoUrl: 'https://github.com/mopay/checkout.git',
      pipelineYaml: buildStarterPipelineYaml('Checkout'),
    });
    expect(client.post).toHaveBeenCalledWith(
      '/security/targets/onboard',
      expect.objectContaining({ repoUrl: 'https://github.com/mopay/checkout.git' }),
    );

    await api.getTargetConfig('wallet svc');
    expect(client.get).toHaveBeenCalledWith('/security/targets/wallet%20svc/config');

    await api.updateTargetConfig('wallet svc', {
      pipelineYaml: buildStarterPipelineYaml('Wallet'),
    });
    expect(client.put).toHaveBeenCalledWith(
      '/security/targets/wallet%20svc/config',
      expect.objectContaining({ pipelineYaml: expect.stringContaining('language: auto') }),
    );

    await api.prepareTargetSandbox('wallet svc');
    expect(client.post).toHaveBeenCalledWith('/security/targets/wallet%20svc/prepare-sandbox', {});

    await api.resyncTarget('wallet svc', { pullRemote: true });
    expect(client.post).toHaveBeenCalledWith('/security/targets/wallet%20svc/resync', {
      pullRemote: true,
    });

    await api.checkTargetDeboard('wallet svc');
    expect(client.get).toHaveBeenCalledWith('/security/targets/wallet%20svc/deboard-check');

    await api.deleteTarget('wallet svc');
    expect(client.delete).toHaveBeenCalledWith('/security/targets/wallet%20svc');
  });

  it('dispatches add and edit modal custom events safely without leaking MouseEvent args', () => {
    const dispatched: Array<{ type: string; detail?: OpenRepoModalDetail }> = [];
    vi.stubGlobal('window', {
      dispatchEvent: (event: Event) => {
        dispatched.push({
          type: event.type,
          detail: (event as CustomEvent<OpenRepoModalDetail>).detail,
        });
        return true;
      },
    });

    openRepoOnboardingModal();
    openRepoConfigModal('mopay-checkout');

    expect(dispatched).toEqual([
      { type: OPEN_REPO_ONBOARDING_EVENT, detail: {} },
      { type: OPEN_REPO_ONBOARDING_EVENT, detail: { editTargetId: 'mopay-checkout' } },
    ]);
    vi.unstubAllGlobals();
  });

  it('stores dept:<targetId>, switches route, and dispatches live focus event when flying to 3D department', () => {
    const storageMap = new Map<string, string>();
    const dispatched: Array<{ type: string; detail?: OfficeFocusDeptDetail }> = [];
    vi.stubGlobal('sessionStorage', {
      setItem: (k: string, v: string) => storageMap.set(k, v),
      getItem: (k: string) => storageMap.get(k) ?? null,
    });
    vi.stubGlobal('window', {
      dispatchEvent: (event: Event) => {
        dispatched.push({
          type: event.type,
          detail: (event as CustomEvent<OfficeFocusDeptDetail>).detail,
        });
        return true;
      },
    });
    const setRoute = vi.fn();

    flyToOfficeDepartment('finledger-pay', setRoute);

    expect(storageMap.get(OFFICE_FOCUS_DEPT_STORAGE_KEY)).toBe('dept:finledger-pay');
    expect(setRoute).toHaveBeenCalledWith('office');
    expect(dispatched).toEqual([
      {
        type: OFFICE_FOCUS_DEPT_EVENT,
        detail: { departmentId: 'dept:finledger-pay' },
      },
    ]);
    vi.unstubAllGlobals();
  });
});
