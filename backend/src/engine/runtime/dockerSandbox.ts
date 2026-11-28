import { execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { ValidationError } from '../../core/errors';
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

export interface BuildDockerRunArgsOptions {
  image: string;
  command: string[];
  hostWorkdir: string;
  containerName: string;
  containerWorkdir?: string;
  envFile?: string;
}

/** Pure function: assembles the exact `docker run` argv, hardened flags first. */
export function buildDockerRunArgs(options: BuildDockerRunArgsOptions): string[] {
  const containerWorkdir = options.containerWorkdir ?? DEFAULT_CONTAINER_WORKDIR;
  const args = [
    'run',
    ...HARDENED_DOCKER_FLAGS,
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

/**
 * FIFO async semaphore limiting concurrent sandbox runs to `max`. A release
 * hands the freed slot directly to the next queued acquirer rather than
 * reopening it to everyone, so ordering is fair and `max` is never exceeded
 * even with bursts of concurrent callers.
 */
export class AsyncSemaphore {
  private available: number;
  private readonly queue: Array<() => void> = [];

  constructor(max: number) {
    this.available = Math.max(1, max);
  }

  acquire(): Promise<() => void> {
    if (this.available > 0) {
      this.available -= 1;
      return Promise.resolve(() => this.release());
    }
    return new Promise((resolve) => {
      this.queue.push(() => {
        this.available -= 1;
        resolve(() => this.release());
      });
    });
  }

  private release(): void {
    this.available += 1;
    const next = this.queue.shift();
    if (next) {
      next();
    }
  }
}

export interface SandboxRunOptions {
  command: string[];
  hostWorkdir: string;
  containerWorkdir?: string;
  envFilePath?: string;
  /** Optional lockfile-cached target runtime image built by TargetSandboxImageBuilder. */
  image?: string;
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

  private runContained(options: SandboxRunOptions): Promise<SandboxRunResult> {
    const containerName = `antflow-sbx-${randomUUID()}`;
    const args = buildDockerRunArgs({
      image: options.image ?? this.image,
      command: options.command,
      hostWorkdir: options.hostWorkdir,
      containerWorkdir: options.containerWorkdir,
      envFile: options.envFilePath,
      containerName,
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
