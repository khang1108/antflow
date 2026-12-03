import { describe, expect, it } from 'vitest';
import type { EnvironmentPlanDto } from '@/shared/api/security/environmentTypes';
import {
  buildProposedLiteralEnvLines,
  computeYamlDiff,
  formatAllowScriptsNotice,
} from '@/features/repositories/onboarding/environmentDiff';

describe('environmentDiff', () => {
  it('marks identical YAML lines as context and ignores CRLF or single trailing newline', () => {
    const before = 'version: 1\nrun:\n  command: npm start\n  port: 3000\n';
    const after = 'version: 1\r\nrun:\r\n  command: npm start\r\n  port: 3000';

    expect(computeYamlDiff(before, after)).toEqual([
      { kind: 'context', text: 'version: 1' },
      { kind: 'context', text: 'run:' },
      { kind: 'context', text: '  command: npm start' },
      { kind: 'context', text: '  port: 3000' },
    ]);
  });

  it('detects added services block lines', () => {
    const before = 'version: 1\nrun:\n  port: 3000\n';
    const after = [
      'version: 1',
      'services:',
      '  - kind: postgres',
      '    initSql: packages/db/init.sql',
      'run:',
      '  port: 3000',
      '',
    ].join('\n');

    expect(computeYamlDiff(before, after)).toEqual([
      { kind: 'context', text: 'version: 1' },
      { kind: 'added', text: 'services:' },
      { kind: 'added', text: '  - kind: postgres' },
      { kind: 'added', text: '    initSql: packages/db/init.sql' },
      { kind: 'context', text: 'run:' },
      { kind: 'context', text: '  port: 3000' },
    ]);
  });

  it('detects removed and changed lines deterministically', () => {
    const before = [
      'version: 1',
      'install:',
      '  - npm ci',
      'run:',
      '  port: 3000',
    ].join('\n');
    const after = [
      'version: 1',
      'run:',
      '  port: 4000',
    ].join('\n');

    expect(computeYamlDiff(before, after)).toEqual([
      { kind: 'context', text: 'version: 1' },
      { kind: 'removed', text: 'install:' },
      { kind: 'removed', text: '  - npm ci' },
      { kind: 'context', text: 'run:' },
      { kind: 'removed', text: '  port: 3000' },
      { kind: 'added', text: '  port: 4000' },
    ]);
  });

  it('formats allowScripts notice or returns null when empty', () => {
    expect(formatAllowScriptsNotice(['bcrypt', 'argon2'])).toBe(
      'Runs install scripts of: bcrypt, argon2',
    );
    expect(formatAllowScriptsNotice([])).toBeNull();
  });

  it('builds proposed literal env lines excluding sidecar, missing values, and existing keys', () => {
    const plan: EnvironmentPlanDto = {
      baseImage: 'node:22-alpine',
      install: ['npm ci --ignore-scripts'],
      run: { command: 'npm start', port: 3000, healthcheck: '/health' },
      env: [
        { name: 'PORT', value: '3000' },
        { name: 'NODE_ENV', value: 'sandbox' },
        { name: 'DATABASE_URL', from: 'sidecar' },
        { name: 'REDIS_URL', value: 'redis://override', from: 'sidecar' },
        { name: 'STRIPE_KEY' },
        { name: 'EXISTING_FLAG', value: 'true' },
      ],
      services: [{ kind: 'postgres', initSql: 'packages/db/init.sql' }],
      allowScripts: [],
    };

    expect(buildProposedLiteralEnvLines(plan, ['EXISTING_FLAG'])).toBe(
      'PORT=3000\nNODE_ENV=sandbox',
    );
  });
});
