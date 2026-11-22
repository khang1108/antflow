import { describe, expect, it } from 'vitest';
import { parseBackendEnv } from '../../../core/config/env';
import {
  buildSafeChildEnv,
  collectConfigSecrets,
  createSecretRedactor,
} from './secretRedactor';

describe('secretRedactor & buildSafeChildEnv', () => {
  it('redacts known secrets longest-first so shorter overlapping fragments cannot leak prefixes', () => {
    const redactor = createSecretRedactor(['short_sec', 'short_sec_plus_much_longer_tail']);
    const out = redactor.redact('leak=short_sec_plus_much_longer_tail and short_sec');

    expect(out).not.toContain('plus_much_longer_tail');
    expect(out).not.toContain('short_sec');
    expect(out).toBe('leak=[REDACTED] and [REDACTED]');
  });

  it('redacts PEM private keys, GitHub PATs, AWS keys/tokens, API keys, JWTs, Bearer headers, and assignments', () => {
    const redactor = createSecretRedactor();
    const pem = [
      '-----BEGIN RSA PRIVATE KEY-----',
      'MIIEowIBAAKCAQEAtestpayload',
      '-----END RSA PRIVATE KEY-----',
    ].join('\n');
    const ghToken = 'ghp_1234567890abcdef123456';
    const ghFineGrained = 'github_pat_11ABCDE_0123456789abcdef';
    const awsKey = 'AKIA1234567890ABCDEF';
    const awsBedrock = 'ABSKbedrocksecret1234567890';
    const apiKey = 'sk-proj-abcdefghijklmnop1234';
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyMSJ9.signature123456';

    const input = [
      pem,
      `pat=${ghToken}`,
      `fg=${ghFineGrained}`,
      `aws=${awsKey}`,
      `bedrock=${awsBedrock}`,
      `openai=${apiKey}`,
      `jwt=${jwt}`,
      'Authorization: Bearer myTopSecretBearer999',
      'password="super_secret_password"',
    ].join('\n');

    const redacted = redactor.redact(input);
    expect(redacted).not.toContain('MIIEowIBAAKCAQEA');
    expect(redacted).not.toContain(ghToken);
    expect(redacted).not.toContain(ghFineGrained);
    expect(redacted).not.toContain(awsKey);
    expect(redacted).not.toContain(awsBedrock);
    expect(redacted).not.toContain(apiKey);
    expect(redacted).not.toContain('signature123456');
    expect(redacted).not.toContain('myTopSecretBearer999');
    expect(redacted).not.toContain('super_secret_password');

    expect(redacted).toContain('[REDACTED_PRIVATE_KEY]');
    expect(redacted).toContain('[REDACTED_GITHUB_TOKEN]');
    expect(redacted).toContain('[REDACTED_AWS_KEY]');
    expect(redacted).toContain('[REDACTED_AWS_TOKEN]');
    expect(redacted).toContain('[REDACTED_API_KEY]');
    expect(redacted).toContain('[REDACTED_JWT]');
  });

  it('redacts nested objects safely without crashing on cycles', () => {
    const redactor = createSecretRedactor(['known-secret-value']);
    const cyclic: Record<string, unknown> = {
      trace: 'failed with known-secret-value',
      nested: ['token=abc123456', 42],
    };
    cyclic.self = cyclic;

    const cleaned = redactor.redactObject(cyclic);
    expect(cleaned.trace).toBe('failed with [REDACTED]');
    expect(cleaned.nested).toEqual(['token=[REDACTED]', 42]);
    expect(cleaned.self).toBe('[CIRCULAR]');
  });

  it('collects secrets cleanly from parsed BackendEnv', () => {
    const env = parseBackendEnv({
      ANTFLOW_HOST: '127.0.0.1',
      ANTFLOW_PORT: '4310',
      ANTFLOW_DB_PATH: ':memory:',
      ANTFLOW_SESSION_TTL_MS: '60000',
      ANTFLOW_AWS_BEARER_TOKEN: 'bedrock-secret-999',
      ANTFLOW_AWS_ACCESS_KEY_ID: 'AKIATESTKEY123456',
      ANTFLOW_AWS_SECRET_ACCESS_KEY: 'aws-secret-pair-val',
      ANTFLOW_GITHUB_SANDBOX_TOKEN: 'ghp_sandbox_secret_1234',
      OAUTH_GOOGLE_CLIENT_ID: 'google-client-id',
      OAUTH_GOOGLE_CLIENT_SECRET: 'google-oauth-secret',
    });

    const secrets = collectConfigSecrets(env);
    expect(secrets).toContain('bedrock-secret-999');
    expect(secrets).toContain('AKIATESTKEY123456');
    expect(secrets).toContain('aws-secret-pair-val');
    expect(secrets).toContain('ghp_sandbox_secret_1234');
    expect(secrets).toContain('google-oauth-secret');
  });

  it('scrubs secrets and loader-hijack env vars from child environments even in overrides', () => {
    const safeEnv = buildSafeChildEnv(
      {
        PATH: '/usr/bin',
        HOME: '/home/nobody',
        NODE_ENV: 'test',
        ANTFLOW_GITHUB_SANDBOX_TOKEN: 'ghp_host_secret',
        ANTFLOW_AWS_BEARER_TOKEN: 'aws_host_secret',
        AWS_SECRET_ACCESS_KEY: 'aws_iam_secret',
        OAUTH_GOOGLE_CLIENT_SECRET: 'oauth_secret',
        RANDOM_API_KEY: 'random_key',
        NODE_OPTIONS: '--require /tmp/evil.js',
        LD_PRELOAD: '/tmp/evil.so',
        BASH_ENV: '/tmp/evil.sh',
        PYTHONSTARTUP: '/tmp/evil.py',
      },
      {
        PORT: '18080',
        NODE_OPTIONS: '--inspect',
        ANTFLOW_AWS_ACCESS_KEY_ID: 'override_denied',
        MY_CUSTOM_TOKEN: 'override_denied',
      },
    );

    expect(safeEnv).toEqual({
      PATH: '/usr/bin',
      HOME: '/home/nobody',
      NODE_ENV: 'test',
      PORT: '18080',
    });
  });
});
