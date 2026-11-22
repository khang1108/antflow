import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseBackendEnv } from './env';

const BASE_ENV = {
  ANTFLOW_HOST: '127.0.0.1',
  ANTFLOW_PORT: '4310',
  ANTFLOW_DB_PATH: ':memory:',
  ANTFLOW_SESSION_TTL_MS: '604800000',
};

describe('parseBackendEnv security engine config', () => {
  it('boots with only required vars and applies safe defaults', () => {
    const env = parseBackendEnv(BASE_ENV);

    expect(env.security.models).toEqual({});
    expect(env.security.aws).toEqual({});
    expect(env.security.sandbox).toEqual({
      image: 'antflow-sandbox:latest',
      maxConcurrent: 2,
      allowLocalFallback: false,
    });
    expect(env.security.github).toEqual({ baseBranch: 'main' });
  });

  it('treats empty strings as unset', () => {
    const env = parseBackendEnv({
      ...BASE_ENV,
      ANTFLOW_MAX_CONCURRENT_SANDBOXES: '',
      ANTFLOW_SANDBOX_ALLOW_LOCAL_FALLBACK: '',
      ANTFLOW_SANDBOX_IMAGE: '',
      ANTFLOW_FAST_PROVIDER: '',
      ANTFLOW_FAST_MODEL: '',
      ANTFLOW_AWS_REGION: '',
    });

    expect(env.security.sandbox.maxConcurrent).toBe(2);
    expect(env.security.sandbox.allowLocalFallback).toBe(false);
    expect(env.security.sandbox.image).toBe('antflow-sandbox:latest');
    expect(env.security.models.fast).toBeUndefined();
    expect(env.security.aws.region).toBeUndefined();
  });

  it('builds a tier only when both provider and model are set', () => {
    const env = parseBackendEnv({
      ...BASE_ENV,
      ANTFLOW_FAST_PROVIDER: 'bedrock',
      ANTFLOW_FAST_MODEL: 'model-fast',
      ANTFLOW_STRONG_PROVIDER: 'bedrock',
    });

    expect(env.security.models.fast).toEqual({ provider: 'bedrock', model: 'model-fast' });
    expect(env.security.models.strong).toBeUndefined();
  });

  it('rejects unknown providers', () => {
    expect(() =>
      parseBackendEnv({ ...BASE_ENV, ANTFLOW_FAST_PROVIDER: 'openai' }),
    ).toThrow();
  });

  it('rejects non-numeric or out-of-range sandbox concurrency', () => {
    expect(() =>
      parseBackendEnv({ ...BASE_ENV, ANTFLOW_MAX_CONCURRENT_SANDBOXES: 'abc' }),
    ).toThrow();
    expect(() =>
      parseBackendEnv({ ...BASE_ENV, ANTFLOW_MAX_CONCURRENT_SANDBOXES: '3' }),
    ).toThrow();
    expect(() =>
      parseBackendEnv({ ...BASE_ENV, ANTFLOW_MAX_CONCURRENT_SANDBOXES: '0' }),
    ).toThrow();
    expect(
      parseBackendEnv({ ...BASE_ENV, ANTFLOW_MAX_CONCURRENT_SANDBOXES: '1' }).security.sandbox
        .maxConcurrent,
    ).toBe(1);
  });

  it('parses the local fallback flag strictly', () => {
    expect(
      parseBackendEnv({ ...BASE_ENV, ANTFLOW_SANDBOX_ALLOW_LOCAL_FALLBACK: 'true' }).security
        .sandbox.allowLocalFallback,
    ).toBe(true);
    expect(() =>
      parseBackendEnv({ ...BASE_ENV, ANTFLOW_SANDBOX_ALLOW_LOCAL_FALLBACK: 'yes' }),
    ).toThrow();
  });

  it('accepts a Bedrock bearer token', () => {
    const env = parseBackendEnv({
      ...BASE_ENV,
      ANTFLOW_AWS_REGION: 'us-east-1',
      ANTFLOW_AWS_BEARER_TOKEN: 'bearer-secret',
    });

    expect(env.security.aws).toEqual({
      region: 'us-east-1',
      bearerToken: 'bearer-secret',
    });
  });

  it('accepts IAM credentials only as a complete pair', () => {
    const env = parseBackendEnv({
      ...BASE_ENV,
      ANTFLOW_AWS_ACCESS_KEY_ID: 'AKIATEST',
      ANTFLOW_AWS_SECRET_ACCESS_KEY: 'secret',
      ANTFLOW_AWS_SESSION_TOKEN: 'session',
    });

    expect(env.security.aws.credentials).toEqual({
      accessKeyId: 'AKIATEST',
      secretAccessKey: 'secret',
      sessionToken: 'session',
    });

    expect(() =>
      parseBackendEnv({ ...BASE_ENV, ANTFLOW_AWS_ACCESS_KEY_ID: 'AKIATEST' }),
    ).toThrow();
    expect(() =>
      parseBackendEnv({ ...BASE_ENV, ANTFLOW_AWS_SECRET_ACCESS_KEY: 'secret' }),
    ).toThrow();
  });

  it('parses GitHub sandbox settings and validates the repo format', () => {
    const env = parseBackendEnv({
      ...BASE_ENV,
      ANTFLOW_GITHUB_SANDBOX_TOKEN: 'ghp_secret',
      ANTFLOW_GITHUB_SANDBOX_REPO: 'team/sandbox-repo',
      ANTFLOW_GITHUB_SANDBOX_BASE_BRANCH: 'develop',
    });

    expect(env.security.github).toEqual({
      token: 'ghp_secret',
      repo: 'team/sandbox-repo',
      baseBranch: 'develop',
    });

    expect(() =>
      parseBackendEnv({ ...BASE_ENV, ANTFLOW_GITHUB_SANDBOX_REPO: 'not a repo' }),
    ).toThrow();
  });

  it('still rejects missing required ANTFLOW vars', () => {
    expect(() => parseBackendEnv({})).toThrow();
  });

  it('parses GitHub App config from inline PEM (unescaping \\n) or key file path and rejects partial setup', () => {
    const inlineEnv = parseBackendEnv({
      ...BASE_ENV,
      ANTFLOW_GITHUB_APP_ID: '123456',
      ANTFLOW_GITHUB_APP_SLUG: 'antflow-security',
      ANTFLOW_GITHUB_APP_PRIVATE_KEY:
        '-----BEGIN RSA PRIVATE KEY-----\\nTESTKEYLINE\\n-----END RSA PRIVATE KEY-----',
    });

    expect(inlineEnv.security.github.app).toEqual({
      appId: '123456',
      slug: 'antflow-security',
      privateKey: '-----BEGIN RSA PRIVATE KEY-----\nTESTKEYLINE\n-----END RSA PRIVATE KEY-----',
    });

    const dir = mkdtempSync(path.join(tmpdir(), 'antflow-gh-env-'));
    try {
      const pemPath = path.join(dir, 'app.pem');
      writeFileSync(pemPath, '-----BEGIN PRIVATE KEY-----\nPEMDATA\n-----END PRIVATE KEY-----\n', 'utf-8');

      const fileEnv = parseBackendEnv({
        ...BASE_ENV,
        ANTFLOW_GITHUB_APP_ID: '123456',
        ANTFLOW_GITHUB_APP_SLUG: 'antflow-security',
        ANTFLOW_GITHUB_APP_PRIVATE_KEY_PATH: pemPath,
      });
      expect(fileEnv.security.github.app?.privateKey).toContain('PEMDATA');

      expect(() =>
        parseBackendEnv({
          ...BASE_ENV,
          ANTFLOW_GITHUB_APP_ID: '123456',
          ANTFLOW_GITHUB_APP_SLUG: 'antflow-security',
          ANTFLOW_GITHUB_APP_PRIVATE_KEY_PATH: path.join(dir, 'missing.pem'),
        }),
      ).toThrow();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }

    expect(() =>
      parseBackendEnv({
        ...BASE_ENV,
        ANTFLOW_GITHUB_APP_ID: '123456',
      }),
    ).toThrow();
  });
});
