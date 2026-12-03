import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { chmodSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BLOCKED_ENV_KEY_PATTERN,
  sidecarKindSchema,
  sidecarServiceSpecSchema,
  type SidecarKind,
  type SidecarServiceSpec,
} from '../../contracts/environmentPlan';
import { ValidationError } from '../../core/errors';
import { resolveContainedPath } from '../guardrails/pathContainment';
import {
  buildSafeChildEnv,
  createSecretRedactor,
  type SecretRedactor,
} from '../guardrails/secretRedactor';
import { SANDBOX_SERVICE_LABEL } from './dockerSandbox';
import { assertSystemNetworkName } from './systemNetwork';

export const SIDECAR_IMAGES: Readonly<Record<SidecarKind, string>> = Object.freeze({
  postgres: 'postgres:16-alpine',
  redis: 'redis:7-alpine',
  mysql: 'mysql:8',
});

export const SIDECAR_PORTS: Readonly<Record<SidecarKind, number>> = Object.freeze({
  postgres: 5432,
  redis: 6379,
  mysql: 3306,
});

const SIDECAR_LABEL = 'antflow.sandbox.sidecar=1';
const DEFAULT_READY_TIMEOUT_MS = 45_000;
const READY_POLL_INTERVAL_MS = 250;
const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const CONTAINER_REF_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/;

export type SidecarBootSpec = SidecarServiceSpec & { repoRoot?: string };

export interface RunningSidecarsHandle {
  urls: Partial<Record<SidecarKind, string>>;
  secrets: string[];
  envFor(requestedSidecarKeys?: readonly string[]): Record<string, string>;
  logsTail(): Promise<string>;
  stop(): Promise<void>;
}

export interface StartSidecarsInput {
  internalNetwork: string;
  specs: readonly SidecarBootSpec[];
  redactor?: SecretRedactor;
  readyTimeoutMs?: number;
  execFileSyncFn?: typeof execFileSync;
}

export type StartSidecarsFn = (input: StartSidecarsInput) => Promise<RunningSidecarsHandle>;

export function resolveSidecarInitSqlMount(repoRoot: string | undefined, initSql: string): string {
  if (!repoRoot || !repoRoot.trim()) {
    throw new ValidationError('Repository root is required to resolve sidecar initSql');
  }
  const resolved = resolveContainedPath(repoRoot, initSql, { mustExist: true, allowRoot: false });
  if (resolved.includes(':')) {
    throw new ValidationError("Sidecar initSql resolved path must not contain ':'");
  }
  const stat = statSync(resolved);
  if (stat.isFile()) {
    return `${resolved}:/docker-entrypoint-initdb.d/01-init.sql:ro`;
  }
  if (stat.isDirectory()) {
    return `${resolved}:/docker-entrypoint-initdb.d:ro`;
  }
  throw new ValidationError('Sidecar initSql must point to a file or directory inside the repository');
}

export function buildSidecarDockerRunArgs(opts: {
  kind: SidecarKind;
  internalNetwork: string;
  containerName: string;
  envFilePath: string;
  initSqlMount?: string;
}): string[] {
  const parsedKind = sidecarKindSchema.safeParse(opts.kind);
  if (!parsedKind.success) {
    throw new ValidationError(`Unsupported sidecar kind '${String(opts.kind)}'`);
  }
  const kind = parsedKind.data;
  const network = assertSystemNetworkName(opts.internalNetwork);
  if (!CONTAINER_REF_PATTERN.test(opts.containerName)) {
    throw new ValidationError('Invalid sidecar container name');
  }
  if (!opts.envFilePath || /[\r\n\0]/.test(opts.envFilePath)) {
    throw new ValidationError('Invalid sidecar envFilePath');
  }
  if (kind === 'redis' && opts.initSqlMount !== undefined) {
    throw new ValidationError("redis sidecar does not support 'initSql'");
  }
  if (opts.initSqlMount !== undefined && /[\r\n\0]/.test(opts.initSqlMount)) {
    throw new ValidationError('Invalid sidecar initSqlMount');
  }

  // Image reference always comes from the pinned allowlist, never from caller/plan input.
  const image = SIDECAR_IMAGES[kind];
  const baseArgs = [
    'run',
    '-d',
    // No --rm: a sidecar that dies on a bad initSql must keep its logs for the agent; stop() removes it.
    '--label',
    SANDBOX_SERVICE_LABEL,
    '--label',
    SIDECAR_LABEL,
    `--network=${network}`,
    `--network-alias=${kind}`,
    '--security-opt=no-new-privileges',
    '--cap-drop=ALL',
    '--cpus=1',
    '--pids-limit=256',
  ];

  if (kind === 'postgres') {
    return [
      ...baseArgs,
      '--memory=512m',
      '--cap-add=CHOWN',
      '--cap-add=SETGID',
      '--cap-add=SETUID',
      '--cap-add=DAC_OVERRIDE',
      '--cap-add=FOWNER',
      '--tmpfs',
      '/var/lib/postgresql/data:rw,size=256m',
      '--tmpfs',
      '/var/run/postgresql:rw,size=32m',
      '--tmpfs',
      '/tmp:rw,size=64m',
      '--name',
      opts.containerName,
      '--env-file',
      opts.envFilePath,
      ...(opts.initSqlMount ? ['-v', opts.initSqlMount] : []),
      image,
    ];
  }

  if (kind === 'redis') {
    return [
      ...baseArgs,
      '--memory=256m',
      '--read-only',
      '--tmpfs',
      '/data:rw,size=64m',
      '--tmpfs',
      '/tmp:rw,size=32m',
      '--name',
      opts.containerName,
      '--env-file',
      opts.envFilePath,
      image,
      'sh',
      '-c',
      'exec redis-server --save "" --appendonly no --requirepass "$REDIS_PASSWORD"',
    ];
  }

  return [
    ...baseArgs,
    '--memory=768m',
    '--cap-add=CHOWN',
    '--cap-add=SETGID',
    '--cap-add=SETUID',
    '--cap-add=DAC_OVERRIDE',
    '--cap-add=FOWNER',
    '--tmpfs',
    '/var/lib/mysql:rw,size=512m',
    '--tmpfs',
    '/var/run/mysqld:rw,size=32m',
    '--tmpfs',
    '/tmp:rw,size=64m',
    '--name',
    opts.containerName,
    '--env-file',
    opts.envFilePath,
    ...(opts.initSqlMount ? ['-v', opts.initSqlMount] : []),
    image,
  ];
}

export function resolveSidecarEnvAssignments(
  urls: Partial<Record<SidecarKind, string>>,
  requestedSidecarKeys: readonly string[] = [],
): Record<string, string> {
  const assignments: Record<string, string> = {};
  if (urls.postgres) {
    assignments.DATABASE_URL = urls.postgres;
  }
  if (urls.redis) {
    assignments.REDIS_URL = urls.redis;
  }
  if (urls.mysql) {
    assignments.MYSQL_URL = urls.mysql;
    if (!urls.postgres) {
      assignments.DATABASE_URL = urls.mysql;
    }
  }

  for (const key of requestedSidecarKeys) {
    if (!ENV_KEY_PATTERN.test(key) || BLOCKED_ENV_KEY_PATTERN.test(key) || key === '__proto__') {
      throw new ValidationError(`Sidecar env key '${key}' is invalid or blocked`);
    }
    const resolvedUrl = /REDIS/i.test(key)
      ? urls.redis
      : /MYSQL/i.test(key)
        ? urls.mysql
        : (urls.postgres ?? urls.mysql ?? urls.redis);
    if (resolvedUrl !== undefined) {
      assignments[key] = resolvedUrl;
    }
  }

  return assignments;
}

function buildSidecarCredentials(kind: SidecarKind): {
  password: string;
  url: string;
  envText: string;
} {
  const password = randomBytes(18).toString('hex');
  if (kind === 'postgres') {
    return {
      password,
      url: `postgresql://antflow:${password}@postgres:${SIDECAR_PORTS.postgres}/app`,
      envText: `POSTGRES_USER=antflow\nPOSTGRES_PASSWORD=${password}\nPOSTGRES_DB=app\n`,
    };
  }
  if (kind === 'redis') {
    return {
      password,
      url: `redis://:${password}@redis:${SIDECAR_PORTS.redis}`,
      envText: `REDIS_PASSWORD=${password}\n`,
    };
  }
  return {
    password,
    url: `mysql://antflow:${password}@mysql:${SIDECAR_PORTS.mysql}/app`,
    envText: `MYSQL_ROOT_PASSWORD=${password}\nMYSQL_USER=antflow\nMYSQL_PASSWORD=${password}\nMYSQL_DATABASE=app\n`,
  };
}

function buildReadinessArgs(kind: SidecarKind, containerId: string): string[] {
  if (kind === 'postgres') {
    // TCP, not the socket: during initdb scripts the entrypoint's temporary server answers on the
    // socket only, and a socket check would pass before initSql has run.
    return ['exec', containerId, 'pg_isready', '-h', '127.0.0.1', '-U', 'antflow', '-d', 'app'];
  }
  if (kind === 'redis') {
    return ['exec', containerId, 'sh', '-c', 'redis-cli -a "$REDIS_PASSWORD" ping'];
  }
  return [
    'exec',
    containerId,
    'sh',
    '-c',
    'mysqladmin ping -h 127.0.0.1 -u root -p"$MYSQL_ROOT_PASSWORD" --silent',
  ];
}

function writeTempEnvFile(envText: string): string {
  const envFilePath = path.join(os.tmpdir(), `antflow-sidecar-env-${randomUUID()}.env`);
  writeFileSync(envFilePath, envText, { encoding: 'utf-8', mode: 0o600 });
  try {
    chmodSync(envFilePath, 0o600);
  } catch {
    // Best-effort on filesystems without POSIX chmod.
  }
  return envFilePath;
}

export async function startSidecars(input: StartSidecarsInput): Promise<RunningSidecarsHandle> {
  const internalNetwork = assertSystemNetworkName(input.internalNetwork);
  const seenKinds = new Set<SidecarKind>();
  for (const spec of input.specs) {
    const parsed = sidecarServiceSpecSchema.safeParse({
      kind: spec.kind,
      ...(spec.initSql !== undefined ? { initSql: spec.initSql } : {}),
    });
    if (!parsed.success) {
      throw new ValidationError(parsed.error.issues.map((issue) => issue.message).join('; '));
    }
    if (seenKinds.has(spec.kind)) {
      throw new ValidationError(`Duplicate sidecar kind '${spec.kind}'`);
    }
    seenKinds.add(spec.kind);
  }

  if (input.specs.length === 0) {
    return {
      urls: {},
      secrets: [],
      envFor: (requestedSidecarKeys) => resolveSidecarEnvAssignments({}, requestedSidecarKeys),
      logsTail: async () => '',
      stop: async () => {},
    };
  }

  const execFn = input.execFileSyncFn ?? execFileSync;
  const readyTimeoutMs = input.readyTimeoutMs ?? DEFAULT_READY_TIMEOUT_MS;
  const urls: Partial<Record<SidecarKind, string>> = {};
  const secrets: string[] = [];
  const started: Array<{ kind: SidecarKind; containerId: string }> = [];

  const redactWithSecrets = (text: string): string => {
    const sidecarRedactor = createSecretRedactor(secrets);
    const firstPass = sidecarRedactor.redact(text);
    return input.redactor ? input.redactor.redact(firstPass) : firstPass;
  };

  const removeContainerBestEffort = (containerRef: string) => {
    try {
      execFn('docker', ['rm', '-f', containerRef], {
        env: buildSafeChildEnv(),
        timeout: 30_000,
        stdio: 'ignore',
      });
    } catch {
      // Best-effort: already stopped or removed.
    }
  };

  let stopPromise: Promise<void> | undefined;
  const stop = (): Promise<void> =>
    (stopPromise ??= (async () => {
      for (const item of [...started].reverse()) {
        removeContainerBestEffort(item.containerId);
      }
    })());

  const logsTail = async (): Promise<string> => {
    const parts: string[] = [];
    for (const item of started) {
      try {
        const out = execFn('docker', ['logs', '--tail', '60', item.containerId], {
          env: buildSafeChildEnv(),
          timeout: 10_000,
          stdio: ['ignore', 'pipe', 'pipe'],
          maxBuffer: 64 * 1024,
        });
        const text = String(out ?? '').trim();
        if (text) {
          parts.push(`[${item.kind}]\n${text.slice(-2000)}`);
        }
      } catch (err) {
        const e = err as { stdout?: unknown; stderr?: unknown };
        const combined = `${String(e.stdout ?? '')}${String(e.stderr ?? '')}`.trim();
        if (combined) {
          parts.push(`[${item.kind}]\n${combined.slice(-2000)}`);
        }
      }
    }
    return redactWithSecrets(parts.join('\n').slice(-4000));
  };

  try {
    for (const spec of input.specs) {
      const initSqlMount = spec.initSql
        ? resolveSidecarInitSqlMount(spec.repoRoot, spec.initSql)
        : undefined;
      const creds = buildSidecarCredentials(spec.kind);
      secrets.push(creds.password, creds.url);

      const containerName = `antflow-sidecar-${spec.kind}-${randomUUID()}`;
      const envFilePath = writeTempEnvFile(creds.envText);
      let rawOut: unknown;
      try {
        const runArgs = buildSidecarDockerRunArgs({
          kind: spec.kind,
          internalNetwork,
          containerName,
          envFilePath,
          ...(initSqlMount ? { initSqlMount } : {}),
        });
        rawOut = execFn('docker', runArgs, {
          env: buildSafeChildEnv(),
          // The first boot pulls the pinned image.
          timeout: 180_000,
          stdio: ['ignore', 'pipe', 'pipe'],
        });
      } catch (runErr) {
        removeContainerBestEffort(containerName);
        throw runErr;
      } finally {
        rmSync(envFilePath, { force: true });
      }

      const rawId =
        typeof rawOut === 'string' || Buffer.isBuffer(rawOut) ? String(rawOut).trim() : '';
      if (rawId && !CONTAINER_REF_PATTERN.test(rawId)) {
        removeContainerBestEffort(containerName);
        throw new ValidationError(`Sidecar '${spec.kind}' returned an invalid container identifier`);
      }
      const containerId = rawId || containerName;
      started.push({ kind: spec.kind, containerId });
      urls[spec.kind] = creds.url;
    }

    for (const item of started) {
      const deadline = Date.now() + Math.max(0, readyTimeoutMs);
      const readinessArgs = buildReadinessArgs(item.kind, item.containerId);
      while (true) {
        try {
          execFn('docker', readinessArgs, {
            env: buildSafeChildEnv(),
            timeout: 5_000,
            stdio: ['ignore', 'pipe', 'pipe'],
          });
          break;
        } catch (err) {
          const remaining = deadline - Date.now();
          if (remaining <= 0) {
            throw err;
          }
          await new Promise((resolve) =>
            setTimeout(resolve, Math.min(READY_POLL_INTERVAL_MS, remaining)),
          );
        }
      }
    }

    return {
      urls: { ...urls },
      secrets: [...secrets],
      envFor: (requestedSidecarKeys) => resolveSidecarEnvAssignments(urls, requestedSidecarKeys),
      logsTail,
      stop,
    };
  } catch (error) {
    const tail = await logsTail();
    await stop();
    const reason = error instanceof Error ? error.message : String(error);
    throw new ValidationError(
      redactWithSecrets(
        `Sidecar startup failed: ${reason}${tail ? `\n--- sidecar log tail ---\n${tail}` : ''}`,
      ),
    );
  }
}
