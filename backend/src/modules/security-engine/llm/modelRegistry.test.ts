import { describe, expect, it } from 'vitest';
import type { BackendEnv } from '../../../core/config/env';
import { createModelRegistry } from './modelRegistry';

function makeSecurity(
  overrides: Partial<BackendEnv['security']> = {},
): BackendEnv['security'] {
  return {
    models: {
      fast: { provider: 'bedrock', model: 'anthropic.claude-haiku-fast-v1' },
      strong: { provider: 'bedrock', model: 'anthropic.claude-strong-v1' },
    },
    aws: { region: 'us-east-1', bearerToken: 'fake-bearer-token-value' },
    sandbox: { image: 'antflow-sandbox:latest', maxConcurrent: 2, allowLocalFallback: false },
    github: { baseBranch: 'main' },
    ...overrides,
  };
}

describe('createModelRegistry', () => {
  it('routes the fast tier to the fast model id', () => {
    const registry = createModelRegistry(makeSecurity());
    const model = registry.getModel('fast');
    expect(model.modelId).toBe('anthropic.claude-haiku-fast-v1');
  });

  it('routes the strong tier to the strong model id', () => {
    const registry = createModelRegistry(makeSecurity());
    const model = registry.getModel('strong');
    expect(model.modelId).toBe('anthropic.claude-strong-v1');
  });

  it('throws when a tier is not configured', () => {
    const registry = createModelRegistry(
      makeSecurity({
        models: { fast: { provider: 'bedrock', model: 'anthropic.claude-haiku-fast-v1' } },
      }),
    );
    expect(() => registry.getModel('strong')).toThrow(/not configured/);
  });

  it('describeHealth never exposes the bearer token or AWS credentials', () => {
    const registry = createModelRegistry(makeSecurity());
    const health = registry.describeHealth();
    const serialized = JSON.stringify(health);

    expect(serialized).not.toContain('fake-bearer-token-value');
    expect(health.authMode).toBe('bearer_token');
    expect(health.configuredTiers).toEqual(['fast', 'strong']);
    expect(health.missingTiers).toEqual([]);
  });

  it('describeHealth reports iam_credentials mode and missing tiers honestly', () => {
    const registry = createModelRegistry(
      makeSecurity({
        aws: {
          region: 'us-east-1',
          credentials: { accessKeyId: 'AKIAFAKE', secretAccessKey: 'fake-secret-value' },
        },
        models: { fast: { provider: 'bedrock', model: 'anthropic.claude-haiku-fast-v1' } },
      }),
    );
    const health = registry.describeHealth();
    const serialized = JSON.stringify(health);

    expect(serialized).not.toContain('fake-secret-value');
    expect(serialized).not.toContain('AKIAFAKE');
    expect(health.authMode).toBe('iam_credentials');
    expect(health.configuredTiers).toEqual(['fast']);
    expect(health.missingTiers).toEqual(['strong']);
  });

  it('describeHealth reports not_configured when no AWS auth is present', () => {
    const registry = createModelRegistry(makeSecurity({ aws: {} }));
    const health = registry.describeHealth();
    expect(health.authMode).toBe('not_configured');
  });
});
