

import { describe, expect, it } from 'vitest';

import {
  buildOnboardPayload,
  buildStarterPipelineYaml,
  buildUpdateConfigPayload
} from '@/features/repositories/repositories.utils';

describe('repositories.utils & CI/CD pipeline contracts', () => {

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
    if(goodOnboard.ok) {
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
});
