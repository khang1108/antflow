import { execFileSync, spawn } from 'node:child_process';
import {
  SYSTEM_NETWORK_LABEL,
  SYSTEM_NETWORK_PATTERN,
  assertNetworkAliases,
  assertSystemNetworkName,
  newSystemNetworkName,
} from './systemNetwork';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ValidationError } from '../../core/errors';
import { AsyncSemaphore } from '../../core/queue/asyncSemaphore';
import { buildSafeChildEnv } from '../guardrails/secretRedactor';

const BLOCKED_ENV_FILE_KEYS =
  /^(NODE_OPTIONS|LD_PRELOAD|LD_LIBRARY_PATH|DYLD_.*|BASH_ENV|ENV|PYTHONSTARTUP)$/i;

/**
 * Minimal KEY=VALUE env-file parser for a target's own `.env.sandbox` (e.g. a
 * fixture's `JWT_TEST_SECRET`). Deliberately bypasses buildSafeChildEnv()'s
 * secret blocklist while still blocking dynamic-linker/runtime-injection keys
 * on host fallback execution.
 */
function parseEnvFile(filePath: string): Record<string, string> {
  let raw: string;
  try {
    raw = readFileSync(filePath, 'utf-8');
  } catch {
    return {};
  }
  const result: Record<string, string> = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(trimmed);
    if (!match) continue;
    const key = match[1]!;
    if (BLOCKED_ENV_FILE_KEYS.test(key)) continue;
    let value = match[2]!;
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    result[key] = value;
  }
  return result;
}

const DEFAULT_CONTAINER_WORKDIR = '/workspace';
const DEFAULT_TIMEOUT_MS = 20_000;
const MAX_OUTPUT_BYTES = 64 * 1024;

// Hard-coded per F07's spec — never configurable at call time, so no caller
// (including a compromised Worker tool call) can ever loosen isolation.
const HARDENED_DOCKER_FLAGS: readonly string[] = [
  '--rm',
  '--network=none',
  '--cap-drop=ALL',
  '--security-opt=no-new-privileges',
  '--read-only',
  '--tmpfs',
  '/tmp:rw,noexec,nosuid,size=128m',
  '--memory=512m',
  '--cpus=1',
  '--pids-limit=128',
  '--user',
  '65534:65534',
];

/** Label on every long-lived service container, so leftovers can be found and reaped. */
export const SANDBOX_SERVICE_LABEL = 'antflow.sandbox.service=1';
const CONTAINER_ID_PATTERN = /^[a-f0-9]{12,64}$/;
const SERVICE_ENV_KEY_PATTERN = /^[A-Z_][A-Z0-9_]*$/;

export interface BuildDockerRunArgsOptions {
  image: string;
  command: string[];
  hostWorkdir: string;
  containerName: string;
  containerWorkdir?: string;
  envFile?: string;
  /**
   * Join the network namespace of this running sandbox service instead of `--network=none`. The
   * service itself runs with `--network=none`, so the shared namespace has loopback only: the two
   * containers can talk to each other and to nothing else.
   */
  joinNetworkOf?: string;
  /**
   * Design §14.4: attach to a harness-created `--internal` system network instead of
   * `--network=none`. Validated against the harness name pattern; never host/bridge. Mutually
   * exclusive with `joinNetworkOf`.
   */
  internalNetwork?: string;
  /** DNS aliases of this container on `internalNetwork` (system members only). */
  aliases?: readonly string[];
  /** Long-lived service container (`docker run -d`, labelled); the caller stops it. */
  detached?: boolean;
  /** Extra plain env for a service (e.g. PORT); keys are validated, never secrets. */
  env?: Record<string, string>;
}

/** Pure function: assembles the exact `docker run` argv, hardened flags first. */
export function buildDockerRunArgs(options: BuildDockerRunArgsOptions): string[] {
  const containerWorkdir = options.containerWorkdir ?? DEFAULT_CONTAINER_WORKDIR;
  if (options.joinNetworkOf !== undefined && !CONTAINER_ID_PATTERN.test(options.joinNetworkOf)) {
    throw new ValidationError('joinNetworkOf must be a sandbox service container id');
  }
  if (options.joinNetworkOf !== undefined && options.detached) {
    throw new ValidationError('A sandbox service always runs with --network=none');
  }
  if (options.joinNetworkOf !== undefined && options.internalNetwork !== undefined) {
    throw new ValidationError('A sandbox joins either a service namespace or a system network, not both');
  }
  if (options.aliases !== undefined && options.internalNetwork === undefined) {
    throw new ValidationError('Network aliases need a system network');
  }
  const network = options.joinNetworkOf
    ? `--network=container:${options.joinNetworkOf}`
    : options.internalNetwork !== undefined
      ? `--network=${assertSystemNetworkName(options.internalNetwork)}`
      : '--network=none';
  const aliasFlags = assertNetworkAliases(options.aliases ?? []).map((alias) => `--network-alias=${alias}`);
  const hardened = HARDENED_DOCKER_FLAGS.flatMap((flag) => (flag === '--network=none' ? [network, ...aliasFlags] : [flag]));
  const args = [
    'run',
    ...(options.detached ? ['-d', '--label', SANDBOX_SERVICE_LABEL] : []),
    ...hardened,
    '--name',
    options.containerName,
    '-v',
    `${options.hostWorkdir}:${containerWorkdir}:rw`,
    '-w',
    containerWorkdir,
  ];
  if (options.envFile) {
    args.push('--env-file', options.envFile);
  }
  for (const [key, value] of Object.entries(options.env ?? {})) {
    if (!SERVICE_ENV_KEY_PATTERN.test(key) || BLOCKED_ENV_FILE_KEYS.test(key)) {
      throw new ValidationError(`Sandbox env key '${key}' is not allowed`);
    }
    args.push('-e', `${key}=${value}`);
  }
  args.push(options.image, ...options.command);
  return args;
}

function appendCapped(current: string, next: string): string {
  if (current.length >= MAX_OUTPUT_BYTES) {
    return current;
  }
  const combined = current + next;
  return combined.length > MAX_OUTPUT_BYTES
    ? `${combined.slice(0, MAX_OUTPUT_BYTES)}\n[TRUNCATED]`
    : combined;
}

export interface SandboxRunOptions {
  command: string[];
  hostWorkdir: string;
  containerWorkdir?: string;
  envFilePath?: string;
  /** Optional lockfile-cached target runtime image built by TargetSandboxImageBuilder. */
  image?: string;
  /** Run inside the (loopback-only) network namespace of a running `startService` container. */
  joinNetworkOf?: string;
  /** Run on a harness-created internal system network (design §14.4). */
  internalNetwork?: string;
}

export interface SandboxServiceOptions {
  command: string[];
  hostWorkdir: string;
  containerWorkdir?: string;
  envFilePath?: string;
  env?: Record<string, string>;
  image?: string;
  /** System member (design §14.4): the internal network and the aliases it answers to. */
  internalNetwork?: string;
  aliases?: readonly string[];
}

export interface SandboxServiceHandle {
  containerId: string;
  /** Last lines of the container's output (unredacted; callers redact before showing anyone). */
  logsTail?(): Promise<string>;
  /**
   * Container stdout since an RFC 3339 instant (unredacted; at most 4000 chars, newest kept). Used
   * for cross-member observations on a system instance (§14.6).
   */
  logsSince?(sinceIso: string): Promise<string>;
  /** Removes the container; idempotent and best-effort. */
  stop(): Promise<void>;
}

export interface SandboxRunResult {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  durationMs: number;
  /** false for LocalProcessSandboxExecutor — callers must never treat that as contained. */
  isolated: boolean;
}

export type SandboxHealth = { status: 'ok' } | { status: 'docker_unavailable'; detail: string };

export interface SandboxExecutor {
  run(options: SandboxRunOptions): Promise<SandboxRunResult>;
  checkHealth(): Promise<SandboxHealth>;
  /**
   * Design §3.2 exploration instance: a long-lived, hardened, `--network=none` container running
   * the target. Only isolated executors offer it; it does not take a `run()` concurrency slot
   * (a slot held for a whole campaign would starve confirmation runs).
   */
  startService?(options: SandboxServiceOptions): Promise<SandboxServiceHandle>;
  /** Design §14.4: creates an `--internal` network with a harness-generated name. */
  createSystemNetwork?(): Promise<SystemNetworkHandle>;
  /** Removes labelled system networks and service containers left by a previous process. */
  sweepOrphans?(): Promise<void>;
}

export interface SystemNetworkHandle {
  name: string;
  /** Removes the network; idempotent and best-effort (members must be stopped first). */
  remove(): Promise<void>;
}

type SpawnFn = typeof spawn;
type ExecFileSyncFn = typeof execFileSync;

export interface DockerSandboxExecutorOptions {
  image: string;
  maxConcurrent: number;
  timeoutMs?: number;
  spawnFn?: SpawnFn;
  execFileSyncFn?: ExecFileSyncFn;
}

export class DockerSandboxExecutor implements SandboxExecutor {
  private readonly semaphore: AsyncSemaphore;
  private readonly image: string;
  private readonly timeoutMs: number;
  private readonly spawnFn: SpawnFn;
  private readonly execFileSyncFn: ExecFileSyncFn;

  constructor(options: DockerSandboxExecutorOptions) {
    this.image = options.image;
    // maxConcurrent is clamped to the spec's <=2 ceiling regardless of what a
    // caller passes in, since the queue semaphore is the actual enforcement
    // point for the "no more than 2 sandboxes at once" invariant.
    this.semaphore = new AsyncSemaphore(Math.min(2, Math.max(1, options.maxConcurrent)));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.spawnFn = options.spawnFn ?? spawn;
    this.execFileSyncFn = options.execFileSyncFn ?? execFileSync;
  }

  async checkHealth(): Promise<SandboxHealth> {
    try {
      this.execFileSyncFn('docker', ['info'], {
        env: buildSafeChildEnv(),
        timeout: 5000,
        stdio: ['ignore', 'ignore', 'pipe'],
      });
      return { status: 'ok' };
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      return { status: 'docker_unavailable', detail };
    }
  }

  async run(options: SandboxRunOptions): Promise<SandboxRunResult> {
    const release = await this.semaphore.acquire();
    try {
      return await this.runContained(options);
    } finally {
      release();
    }
  }

  async startService(options: SandboxServiceOptions): Promise<SandboxServiceHandle> {
    const containerName = `antflow-svc-${randomUUID()}`;
    const args = buildDockerRunArgs({
      image: options.image ?? this.image,
      command: options.command,
      hostWorkdir: options.hostWorkdir,
      containerWorkdir: options.containerWorkdir,
      envFile: options.envFilePath,
      containerName,
      detached: true,
      ...(options.env ? { env: options.env } : {}),
      ...(options.internalNetwork !== undefined ? { internalNetwork: options.internalNetwork } : {}),
      ...(options.aliases !== undefined ? { aliases: options.aliases } : {}),
    });
    const out = this.execFileSyncFn('docker', args, {
      env: buildSafeChildEnv(),
      timeout: 180_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const containerId = String(out).trim();
    if (!CONTAINER_ID_PATTERN.test(containerId)) {
      this.removeContainer(containerName);
      throw new ValidationError('Sandbox service did not start');
    }
    let stopped = false;
    return {
      containerId,
      logsTail: async () => {
        try {
          return String(
            this.execFileSyncFn('docker', ['logs', '--tail', '60', containerId], {
              env: buildSafeChildEnv(),
              timeout: 10_000,
              stdio: ['ignore', 'pipe', 'pipe'],
              maxBuffer: MAX_OUTPUT_BYTES,
            }),
          ).slice(-4000);
        } catch (error) {
          const e = error as { stdout?: unknown; stderr?: unknown };
          return `${String(e.stdout ?? '')}${String(e.stderr ?? '')}`.slice(-4000);
        }
      },
      logsSince: async (sinceIso: string) => {
        if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/.test(sinceIso)) return '';
        try {
          return String(
            this.execFileSyncFn('docker', ['logs', '--since', sinceIso, containerId], {
              env: buildSafeChildEnv(),
              timeout: 10_000,
              stdio: ['ignore', 'pipe', 'pipe'],
              maxBuffer: MAX_OUTPUT_BYTES,
            }),
          ).slice(-4000);
        } catch {
          return '';
        }
      },
      stop: async () => {
        if (stopped) return;
        stopped = true;
        this.removeContainer(containerId);
      },
    };
  }

  async createSystemNetwork(): Promise<SystemNetworkHandle> {
    const name = newSystemNetworkName();
    this.execFileSyncFn('docker', ['network', 'create', '--internal', '--label', SYSTEM_NETWORK_LABEL, name], {
      env: buildSafeChildEnv(),
      timeout: 30_000,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let removed = false;
    return {
      name,
      remove: async () => {
        if (removed) return;
        removed = true;
        this.removeNetwork(name);
      },
    };
  }

  async sweepOrphans(): Promise<void> {
    const list = (args: string[]): string[] => {
      try {
        return String(this.execFileSyncFn('docker', args, { env: buildSafeChildEnv(), timeout: 30_000, stdio: ['ignore', 'pipe', 'pipe'] }))
          .split(/\s+/)
          .filter((id) => id.length > 0);
      } catch {
        return [];
      }
    };
    for (const id of list(['ps', '-aq', '--filter', `label=${SANDBOX_SERVICE_LABEL}`])) {
      if (CONTAINER_ID_PATTERN.test(id)) this.removeContainer(id);
    }
    for (const name of list(['network', 'ls', '-q', '--filter', `label=${SYSTEM_NETWORK_LABEL}`, '--format', '{{.Name}}'])) {
      if (SYSTEM_NETWORK_PATTERN.test(name)) this.removeNetwork(name);
    }
  }

  private removeNetwork(name: string): void {
    try {
      this.execFileSyncFn('docker', ['network', 'rm', assertSystemNetworkName(name)], { env: buildSafeChildEnv(), timeout: 30_000, stdio: 'ignore' });
    } catch {
      // Best-effort: already gone.
    }
  }

  private removeContainer(nameOrId: string): void {
    try {
      this.execFileSyncFn('docker', ['rm', '-f', nameOrId], { env: buildSafeChildEnv(), timeout: 30_000, stdio: 'ignore' });
    } catch {
      // Best-effort: already gone.
    }
  }

  private runContained(options: SandboxRunOptions): Promise<SandboxRunResult> {
    const containerName = `antflow-sbx-${randomUUID()}`;
    const args = buildDockerRunArgs({
      image: options.image ?? this.image,
      command: options.command,
      hostWorkdir: options.hostWorkdir,
      containerWorkdir: options.containerWorkdir,
      envFile: options.envFilePath,
      containerName,
      ...(options.joinNetworkOf ? { joinNetworkOf: options.joinNetworkOf } : {}),
      ...(options.internalNetwork !== undefined ? { internalNetwork: options.internalNetwork } : {}),
    });

    return new Promise((resolve) => {
      const startedAt = Date.now();
      let stdout = '';
      let stderr = '';
      let timedOut = false;

      const child = this.spawnFn('docker', args, { env: buildSafeChildEnv() });

      const killTimer = setTimeout(() => {
        timedOut = true;
        try {
          this.execFileSyncFn('docker', ['kill', containerName], {
            env: buildSafeChildEnv(),
            timeout: 5000,
          });
        } catch {
          // Best-effort: the container may have already exited on its own.
        }
      }, this.timeoutMs);

      child.stdout?.on('data', (chunk: Buffer) => {
        stdout = appendCapped(stdout, chunk.toString('utf-8'));
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr = appendCapped(stderr, chunk.toString('utf-8'));
      });
      child.on('error', (error) => {
        clearTimeout(killTimer);
        resolve({
          exitCode: null,
          stdout,
          stderr: appendCapped(stderr, error.message),
          timedOut,
          durationMs: Date.now() - startedAt,
          isolated: true,
        });
      });
      child.on('close', (exitCode) => {
        clearTimeout(killTimer);
        resolve({ exitCode, stdout, stderr, timedOut, durationMs: Date.now() - startedAt, isolated: true });
      });
    });
  }
}

export interface LocalProcessSandboxExecutorOptions {
  maxConcurrent: number;
  timeoutMs?: number;
  spawnFn?: SpawnFn;
}

/**
 * Opt-in, non-isolated fallback — only ever constructed by createSandboxExecutor()
 * when ANTFLOW_SANDBOX_ALLOW_LOCAL_FALLBACK=true, and only ever used when Docker's
 * own health check has already failed. `run()` results always carry isolated:false
 * so nothing downstream can mistake this for the hardened container path.
 */
export class LocalProcessSandboxExecutor implements SandboxExecutor {
  private readonly semaphore: AsyncSemaphore;
  private readonly timeoutMs: number;
  private readonly spawnFn: SpawnFn;

  constructor(options: LocalProcessSandboxExecutorOptions) {
    // Same <=2 ceiling as DockerSandboxExecutor — the "no more than 2 sandboxes
    // at once" invariant applies to whichever executor is actually running.
    this.semaphore = new AsyncSemaphore(Math.min(2, Math.max(1, options.maxConcurrent)));
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.spawnFn = options.spawnFn ?? spawn;
  }

  async checkHealth(): Promise<SandboxHealth> {
    return { status: 'ok' };
  }

  async run(options: SandboxRunOptions): Promise<SandboxRunResult> {
    if (options.joinNetworkOf || options.internalNetwork !== undefined) {
      // On the host, "the service's loopback" would be the host's own loopback.
      throw new ValidationError('The local fallback cannot join a sandbox service network');
    }
    const release = await this.semaphore.acquire();
    try {
      return await this.runLocally(options);
    } finally {
      release();
    }
  }

  private runLocally(options: SandboxRunOptions): Promise<SandboxRunResult> {
    const [cmd, ...rest] = options.command;
    if (!cmd) {
      throw new ValidationError('Sandbox run command must not be empty');
    }

    return new Promise((resolve) => {
      const startedAt = Date.now();
      let stdout = '';
      let stderr = '';
      let timedOut = false;

      const fileEnv = options.envFilePath ? parseEnvFile(options.envFilePath) : {};
      const child = this.spawnFn(cmd, rest, {
        cwd: options.hostWorkdir,
        env: { ...buildSafeChildEnv(), ...fileEnv },
      });

      const killTimer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGKILL');
      }, this.timeoutMs);

      child.stdout?.on('data', (chunk: Buffer) => {
        stdout = appendCapped(stdout, chunk.toString('utf-8'));
      });
      child.stderr?.on('data', (chunk: Buffer) => {
        stderr = appendCapped(stderr, chunk.toString('utf-8'));
      });
      child.on('error', (error) => {
        clearTimeout(killTimer);
        resolve({
          exitCode: null,
          stdout,
          stderr: appendCapped(stderr, error.message),
          timedOut,
          durationMs: Date.now() - startedAt,
          isolated: false,
        });
      });
      child.on('close', (exitCode) => {
        clearTimeout(killTimer);
        resolve({
          exitCode,
          stdout,
          stderr,
          timedOut,
          durationMs: Date.now() - startedAt,
          isolated: false,
        });
      });
    });
  }
}

/** Only reachable when Docker's own checkHealth() has already failed. */
class FallbackSandboxExecutor implements SandboxExecutor {
  constructor(
    private readonly primary: DockerSandboxExecutor,
    private readonly fallback: LocalProcessSandboxExecutor,
  ) {}

  checkHealth(): Promise<SandboxHealth> {
    return this.primary.checkHealth();
  }

  async run(options: SandboxRunOptions): Promise<SandboxRunResult> {
    const health = await this.primary.checkHealth();
    if (health.status === 'ok') {
      return this.primary.run(options);
    }
    return this.fallback.run(options);
  }

  async startService(options: SandboxServiceOptions): Promise<SandboxServiceHandle> {
    const health = await this.primary.checkHealth();
    if (health.status !== 'ok') throw new ValidationError('Sandbox services need Docker; the local fallback has none');
    return this.primary.startService(options);
  }
}

export interface SandboxSecurityConfig {
  image: string;
  maxConcurrent: number;
  allowLocalFallback: boolean;
}

/**
 * Docker is always the default. LocalProcessSandboxExecutor is only ever
 * reachable when `allowLocalFallback` is true (ANTFLOW_SANDBOX_ALLOW_LOCAL_FALLBACK)
 * AND Docker's health check fails at run time — never chosen pre-emptively.
 */
export function createSandboxExecutor(config: SandboxSecurityConfig): SandboxExecutor {
  const docker = new DockerSandboxExecutor({ image: config.image, maxConcurrent: config.maxConcurrent });
  if (!config.allowLocalFallback) {
    return docker;
  }
  const local = new LocalProcessSandboxExecutor({ maxConcurrent: config.maxConcurrent });
  return new FallbackSandboxExecutor(docker, local);
}
