import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ValidationError } from '../../core/errors';
import { createSecretRedactor } from '../guardrails/secretRedactor';
import {
  SIDECAR_IMAGES,
  SIDECAR_PORTS,
  buildSidecarDockerRunArgs,
  resolveSidecarEnvAssignments,
  resolveSidecarInitSqlMount,
  startSidecars,
} from './sidecars';

const NETWORK = 'antflow-sys-0123456789abcdef';

describe('sidecars', () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length > 0) {
      rmSync(dirs.pop()!, { recursive: true, force: true });
    }
  });

  const makeTempDir = () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'antflow-sidecars-test-'));
    dirs.push(dir);
    return dir;
  };

  it('pins allowlisted images and ports and enforces internal network and hardening flags', () => {
    expect(SIDECAR_IMAGES).toEqual({
      postgres: 'postgres:16-alpine',
      redis: 'redis:7-alpine',
      mysql: 'mysql:8',
    });
    expect(SIDECAR_PORTS).toEqual({
      postgres: 5432,
      redis: 6379,
      mysql: 3306,
    });

    const pgArgs = buildSidecarDockerRunArgs({
      kind: 'postgres',
      internalNetwork: NETWORK,
      containerName: 'antflow-sidecar-pg-1',
      envFilePath: '/tmp/pg.env',
      initSqlMount: '/repo/db/init.sql:/docker-entrypoint-initdb.d/01-init.sql:ro',
      ...({ image: 'evil/attacker:latest' } as Record<string, unknown>),
    } as Parameters<typeof buildSidecarDockerRunArgs>[0]);

    expect(pgArgs).toContain(`--network=${NETWORK}`);
    expect(pgArgs).toContain('--network-alias=postgres');
    expect(pgArgs).toContain('--security-opt=no-new-privileges');
    expect(pgArgs).toContain('--cap-drop=ALL');
    expect(pgArgs).toContain('--memory=512m');
    expect(pgArgs).toContain('postgres:16-alpine');
    expect(pgArgs).not.toContain('evil/attacker:latest');
    // A sidecar that dies on a bad initSql keeps its logs until stop() removes it.
    expect(pgArgs).not.toContain('--rm');
    expect(pgArgs.join(' ')).toContain('-v /repo/db/init.sql:/docker-entrypoint-initdb.d/01-init.sql:ro');

    const redisArgs = buildSidecarDockerRunArgs({
      kind: 'redis',
      internalNetwork: NETWORK,
      containerName: 'antflow-sidecar-redis-1',
      envFilePath: '/tmp/redis.env',
    });
    expect(redisArgs).toContain(`--network=${NETWORK}`);
    expect(redisArgs).toContain('--network-alias=redis');
    expect(redisArgs).toContain('--read-only');
    expect(redisArgs).toContain('--memory=256m');
    expect(redisArgs).toContain('redis:7-alpine');
    expect(redisArgs.slice(-3)).toEqual([
      'sh',
      '-c',
      'exec redis-server --save "" --appendonly no --requirepass "$REDIS_PASSWORD"',
    ]);

    const mysqlArgs = buildSidecarDockerRunArgs({
      kind: 'mysql',
      internalNetwork: NETWORK,
      containerName: 'antflow-sidecar-mysql-1',
      envFilePath: '/tmp/mysql.env',
    });
    expect(mysqlArgs).toContain(`--network=${NETWORK}`);
    expect(mysqlArgs).toContain('--network-alias=mysql');
    expect(mysqlArgs).toContain('--memory=768m');
    expect(mysqlArgs).toContain('mysql:8');

    expect(() =>
      buildSidecarDockerRunArgs({
        kind: 'postgres',
        internalNetwork: 'bridge',
        containerName: 'antflow-sidecar-pg-2',
        envFilePath: '/tmp/pg.env',
      }),
    ).toThrow(ValidationError);

    expect(() =>
      buildSidecarDockerRunArgs({
        kind: 'redis',
        internalNetwork: NETWORK,
        containerName: 'antflow-sidecar-redis-2',
        envFilePath: '/tmp/redis.env',
        initSqlMount: '/repo/init.sql:/docker-entrypoint-initdb.d/01-init.sql:ro',
      }),
    ).toThrow(ValidationError);
  });

  it('resolveSidecarInitSqlMount enforces path containment and allows valid file/dir mounts', () => {
    const repo = makeTempDir();
    const outside = makeTempDir();
    const outsideFile = path.join(outside, 'outside.sql');
    writeFileSync(outsideFile, 'SELECT 1;\n');

    mkdirSync(path.join(repo, 'db', 'migrations'), { recursive: true });
    const sqlFile = path.join(repo, 'db', 'init.sql');
    writeFileSync(sqlFile, 'CREATE TABLE items (id INT);\n');
    writeFileSync(path.join(repo, '.env.sandbox'), 'JWT_SECRET=demo\n');
    const symlinkEscape = path.join(repo, 'db', 'escape.sql');
    symlinkSync(outsideFile, symlinkEscape);

    expect(() => resolveSidecarInitSqlMount(undefined, 'db/init.sql')).toThrow(ValidationError);
    expect(() => resolveSidecarInitSqlMount(repo, '../outside.sql')).toThrow();
    expect(() => resolveSidecarInitSqlMount(repo, '/etc/passwd')).toThrow();
    expect(() => resolveSidecarInitSqlMount(repo, '.env.sandbox')).toThrow();
    expect(() => resolveSidecarInitSqlMount(repo, 'db/escape.sql')).toThrow();
    expect(() => resolveSidecarInitSqlMount(repo, 'db/missing.sql')).toThrow();

    const fileMount = resolveSidecarInitSqlMount(repo, 'db/init.sql');
    expect(fileMount).toMatch(/\/db\/init\.sql:\/docker-entrypoint-initdb\.d\/01-init\.sql:ro$/);

    const dirMount = resolveSidecarInitSqlMount(repo, 'db/migrations');
    expect(dirMount).toMatch(/\/db\/migrations:\/docker-entrypoint-initdb\.d:ro$/);
  });

  it('resolveSidecarEnvAssignments populates defaults, custom sidecar keys, and blocks unsafe keys', () => {
    const urls = {
      postgres: 'postgresql://antflow:pgpw@postgres:5432/app',
      redis: 'redis://:rdpw@redis:6379',
      mysql: 'mysql://antflow:mypw@mysql:3306/app',
    };

    expect(
      resolveSidecarEnvAssignments(urls, ['PRIMARY_DSN', 'APP_REDIS_URL', 'REPORT_MYSQL_DSN']),
    ).toEqual({
      DATABASE_URL: urls.postgres,
      REDIS_URL: urls.redis,
      MYSQL_URL: urls.mysql,
      PRIMARY_DSN: urls.postgres,
      APP_REDIS_URL: urls.redis,
      REPORT_MYSQL_DSN: urls.mysql,
    });

    expect(resolveSidecarEnvAssignments({ mysql: urls.mysql }, ['CUSTOM_URL'])).toEqual({
      MYSQL_URL: urls.mysql,
      DATABASE_URL: urls.mysql,
      CUSTOM_URL: urls.mysql,
    });

    expect(resolveSidecarEnvAssignments({ postgres: urls.postgres }, ['CACHE_REDIS_URL'])).toEqual({
      DATABASE_URL: urls.postgres,
    });

    for (const badKey of ['LD_PRELOAD', 'NODE_OPTIONS', '123INVALID', '__proto__']) {
      expect(() => resolveSidecarEnvAssignments(urls, [badKey])).toThrow(ValidationError);
    }
  });

  it('startSidecars generates distinct random credentials via 0o600 temp env-files and cleans up on stop', async () => {
    const seenRuns: Array<{ args: string[]; envFileContents: string; envFileMode: number; envFilePath: string }> = [];

    const runExec = vi.fn((_cmd: string, args: readonly string[]) => {
      if (args[0] === 'run') {
        const envFlagIdx = args.indexOf('--env-file');
        const envFilePath = args[envFlagIdx + 1]!;
        const envFileContents = readFileSync(envFilePath, 'utf-8');
        const mode = statSync(envFilePath).mode & 0o777;
        seenRuns.push({ args: [...args], envFileContents, envFileMode: mode, envFilePath });
        return `cid-${seenRuns.length}\n`;
      }
      if (args[0] === 'exec' && args.includes('pg_isready')) {
        // Readiness over TCP: the init-time temporary server answers on the socket only.
        expect(args.slice(args.indexOf('pg_isready'), args.indexOf('pg_isready') + 3)).toEqual(['pg_isready', '-h', '127.0.0.1']);
      }
      if (args[0] === 'exec') {
        return 'accepting connections\n';
      }
      return '';
    });

    const handleA = await startSidecars({
      internalNetwork: NETWORK,
      specs: [{ kind: 'postgres' }, { kind: 'redis' }],
      execFileSyncFn: runExec as never,
    });

    const handleB = await startSidecars({
      internalNetwork: NETWORK,
      specs: [{ kind: 'postgres' }, { kind: 'redis' }],
      execFileSyncFn: runExec as never,
    });

    expect(handleA.urls.postgres).not.toBe(handleB.urls.postgres);
    expect(handleA.urls.redis).not.toBe(handleB.urls.redis);
    expect(handleA.secrets.length).toBe(4);
    for (const secret of handleA.secrets) {
      expect(handleA.urls.postgres?.includes(secret) || handleA.urls.redis?.includes(secret)).toBe(true);
    }

    for (const captured of seenRuns) {
      expect(captured.envFileMode).toBe(0o600);
      expect(existsSync(captured.envFilePath)).toBe(false);
      for (const secret of [...handleA.secrets, ...handleB.secrets]) {
        expect(captured.args.join(' ')).not.toContain(secret);
      }
    }

    expect(seenRuns[0]!.envFileContents).toContain('POSTGRES_PASSWORD=');
    expect(seenRuns[1]!.envFileContents).toContain('REDIS_PASSWORD=');

    await handleA.stop();
    await handleA.stop();
    const rmCalls = runExec.mock.calls.filter(([, args]) => args[0] === 'rm');
    expect(rmCalls.map(([, args]) => args)).toEqual([
      ['rm', '-f', 'cid-2'],
      ['rm', '-f', 'cid-1'],
    ]);
  });

  it('cleans up started containers and redacts leaked credentials on readiness failure', async () => {
    let leakedSecret = '';
    const execMock = vi.fn((_cmd: string, args: readonly string[]) => {
      if (args[0] === 'run') {
        const envFilePath = args[args.indexOf('--env-file') + 1]!;
        const contents = readFileSync(envFilePath, 'utf-8');
        const match = /POSTGRES_PASSWORD=([a-f0-9]+)/.exec(contents); // ggignore: test regex, not a secret
        if (match) leakedSecret = match[1]!;
        return 'pg-cid-123456\n';
      }
      if (args[0] === 'exec') {
        throw new Error(`connection failed using ${leakedSecret} and ORG_SECRET_987654`);
      }
      if (args[0] === 'logs') {
        return `FATAL: password authentication failed for ${leakedSecret} ORG_SECRET_987654`;
      }
      return '';
    });

    const orgRedactor = createSecretRedactor(['ORG_SECRET_987654']);
    let caughtMessage = '';
    try {
      await startSidecars({
        internalNetwork: NETWORK,
        specs: [{ kind: 'postgres' }],
        redactor: orgRedactor,
        readyTimeoutMs: 10,
        execFileSyncFn: execMock as never,
      });
    } catch (err) {
      expect(err).toBeInstanceOf(ValidationError);
      caughtMessage = (err as Error).message;
    }

    expect(leakedSecret).not.toBe('');
    expect(caughtMessage).not.toContain(leakedSecret);
    expect(caughtMessage).not.toContain('ORG_SECRET_987654');
    expect(caughtMessage).toContain('[REDACTED]');
    expect(execMock).toHaveBeenCalledWith(
      'docker',
      ['rm', '-f', 'pg-cid-123456'],
      expect.anything(),
    );
  });

  it('returns an empty handle for empty specs and rejects duplicate kinds or redis initSql', async () => {
    const empty = await startSidecars({ internalNetwork: NETWORK, specs: [] });
    expect(empty.urls).toEqual({});
    expect(empty.secrets).toEqual([]);
    expect(empty.envFor()).toEqual({});
    expect(await empty.logsTail()).toBe('');
    await empty.stop();

    await expect(
      startSidecars({
        internalNetwork: NETWORK,
        specs: [{ kind: 'postgres' }, { kind: 'postgres' }],
      }),
    ).rejects.toThrow(ValidationError);

    await expect(
      startSidecars({
        internalNetwork: NETWORK,
        specs: [{ kind: 'redis', initSql: 'db/init.sql' } as never],
      }),
    ).rejects.toThrow(ValidationError);
  });
});
