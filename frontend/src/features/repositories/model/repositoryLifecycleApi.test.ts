import type { HttpClient } from '@/shared/api/httpClient';

import { createSecurityApi } from '@/shared/api/securityApi';

import { describe, expect, it, vi } from 'vitest';

import {
  buildStarterPipelineYaml
} from '@/features/repositories/repositories.utils';

describe('repositories.utils & CI/CD pipeline contracts', () => {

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
});
