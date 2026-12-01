import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { chmodSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ConflictError, ValidationError } from '../../core/errors';
import type { VaultCrypto } from '../../core/security';
import { resolveContainedEnvFilePath } from '../../engine/code-graph/detect/envResolver';
import type { TargetManifest } from '../../contracts/types';
import { resolveContainedPath } from '../../engine/guardrails/pathContainment';
import { buildSafeChildEnv } from '../../engine/guardrails/secretRedactor';
import type { TargetSandboxImageBuilder } from '../../engine/sandbox/targetImageBuilder';
import { decryptTargetDotEnv } from '../../platform/targets/targetEnvVault';
import { GIT_SAFE_ARGS } from '../../platform/targets/targetRegistry';
import type { SecurityTargetsRepository } from '../../platform/targets/targets.repository';
import type { DeploymentConfig, DeploymentPort, DeploymentTarget, Upstream } from './deploymentPort';

const execFileAsync = promisify(execFile);

export const DEPLOYMENT_LABEL = 'antflow.deployment=1';
const CONTAINER_APP_DIR = '/app';
const DEFAULT_IMAGE = 'antflow-sandbox:latest';
const HEALTH_TIMEOUT_MS = 45_000;
const SAFE_DOCKER_IMAGE_RE = /^[a-z0-9][a-z0-9._/-]{0,160}(?::[A-Za-z0-9._-]{1,80})?$/;

/**
 * Hard-coded isolation (decision 6 of the P3 plan); never configurable per target. Unlike the
 * exploit sandbox the container needs a network to publish its port, so egress is NOT blocked:
 * an honest limitation recorded as threat #19.
 */
const HARDENED_FLAGS: readonly string[] = [
  '--read-only',
  '--tmpfs', '/tmp:rw,nosuid,size=128m',
  '--cap-drop=ALL',
  '--security-opt=no-new-privileges',
  '--pids-limit=128',
  '--memory=384m',
  '--cpus=1',
  '--user', '65534:65534',
];

export interface BuildDeploymentRunArgsInput {
  image: string;
  containerName: string;
  hostDir: string;
  deployment: DeploymentConfig;
  labels: Record<string, string>;
  envFilePath?: string;
}

/** Pure: the exact `docker run` argv. The port binds to loopback only. */
export function buildDeploymentRunArgs(input: BuildDeploymentRunArgsInput): string[] {
  const command = input.deployment.buildCommand
    ? `${input.deployment.buildCommand} && ${input.deployment.startCommand}`
    : input.deployment.startCommand;
  return [
    'run', '-d', '--rm',
    '--name', input.containerName,
    ...HARDENED_FLAGS,
    ...Object.entries(input.labels).flatMap(([k, v]) => ['--label', `${k}=${v}`]),
    '--label', DEPLOYMENT_LABEL,
    '-v', `${input.hostDir}:${CONTAINER_APP_DIR}:ro`,
    '-w', CONTAINER_APP_DIR,
    ...(input.envFilePath ? ['--env-file', input.envFilePath] : []),
    '-e', 'HOST=0.0.0.0',
    '-e', `PORT=${input.deployment.port}`,
    '-e', 'NODE_ENV=production',
    '-e', 'HOME=/tmp',
    '-e', 'npm_config_cache=/tmp/.npm',
    '-e', 'npm_config_update_notifier=false',
    '-p', `127.0.0.1::${input.deployment.port}`,
    input.image,
    'sh', '-c', command,
  ];
}

interface Running {
  stable: Upstream | null;
  candidate: Upstream | null;
}

export interface LocalDockerDeploymentOptions {
  image?: string;
  defaultImage?: string;
  targetImageBuilder?: TargetSandboxImageBuilder;
  targetsRepo?: Pick<SecurityTargetsRepository, 'getByTargetId' | 'getEncryptedEnv'>;
  vaultCrypto?: VaultCrypto;
  targetsRoot?: string;
  fetchImpl?: typeof fetch;
  dockerExec?: (args: string[], timeoutMs?: number) => Promise<string>;
  gitExec?: (cwd: string, args: string[]) => Promise<string>;
}

async function defaultDocker(args: string[], timeoutMs = 60_000): Promise<string> {
  const { stdout } = await execFileAsync('docker', args, { env: buildSafeChildEnv(), timeout: timeoutMs, maxBuffer: 1024 * 1024 });
  return stdout.trim();
}

async function defaultGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', [...GIT_SAFE_ARGS, ...args], { cwd, env: buildSafeChildEnv(), timeout: 15_000 });
  return stdout.trim();
}

function validateSafeImageTag(candidate: string | undefined, fallback: string): string {
  const trimmed = candidate?.trim();
  if (!trimmed) return fallback;
  if (!SAFE_DOCKER_IMAGE_RE.test(trimmed) || trimmed.includes('..')) {
    throw new ValidationError(`Unsafe Docker image '${trimmed}'`);
  }
  return trimmed;
}

export function createLocalDockerDeployment(options: LocalDockerDeploymentOptions = {}): DeploymentPort & { cleanupOrphans(): Promise<void> } {
  const fallbackImage = options.defaultImage ?? options.image ?? DEFAULT_IMAGE;
  const fetchImpl = options.fetchImpl ?? fetch;
  const docker = options.dockerExec ?? defaultDocker;
  const git = options.gitExec ?? defaultGit;
  const running = new Map<string, Running>();
  const locks = new Map<string, Promise<unknown>>();
  const tempEnvDirs = new Map<string, string>();

  const key = (t: Pick<DeploymentTarget, 'orgId' | 'targetId'>) => `${t.orgId}\u0000${t.targetId}`;
  const slot = (t: Pick<DeploymentTarget, 'orgId' | 'targetId'>) => {
    const k = key(t);
    let r = running.get(k);
    if (!r) {
      r = { stable: null, candidate: null };
      running.set(k, r);
    }
    return r;
  };

  /** Serialises start/stop/promote per target. */
  function serialize<T>(t: Pick<DeploymentTarget, 'orgId' | 'targetId'>, fn: () => Promise<T>): Promise<T> {
    const k = key(t);
    const prev = locks.get(k) ?? Promise.resolve();
    const next = prev.catch(() => undefined).then(fn);
    locks.set(k, next);
    return next;
  }

  function cleanupTempEnvForContainer(containerId: string) {
    const tempDir = tempEnvDirs.get(containerId);
    if (!tempDir) return;
    tempEnvDirs.delete(containerId);
    rmSync(tempDir, { recursive: true, force: true });
  }

  async function stopContainer(upstream: Upstream | null) {
    if (!upstream) return;
    try {
      await docker(['rm', '-f', upstream.containerId], 30_000).catch(() => undefined);
    } finally {
      cleanupTempEnvForContainer(upstream.containerId);
    }
  }

  async function waitHealthy(url: URL, healthPath: string, containerId: string) {
    const deadline = Date.now() + HEALTH_TIMEOUT_MS;
    while (Date.now() < deadline) {
      try {
        const res = await fetchImpl(new URL(healthPath, url), { signal: AbortSignal.timeout(2000) });
        if (res.ok) return;
      } catch {
        // Not up yet.
      }
      await new Promise((r) => setTimeout(r, 500));
    }
    await stopContainer({ url, containerId, commitSha: null });
    throw new ConflictError(`Deployment did not become healthy at ${healthPath} within ${HEALTH_TIMEOUT_MS / 1000}s`);
  }

  async function resolveTargetManifest(target: DeploymentTarget): Promise<TargetManifest | null> {
    if (!options.targetsRepo) return null;
    try {
      const record = await options.targetsRepo.getByTargetId(target.orgId, target.targetId);
      return record?.manifest ?? null;
    } catch {
      return null;
    }
  }

  async function resolveDeploymentImage(
    target: DeploymentTarget,
    manifest: TargetManifest | null,
    hostDir: string,
  ): Promise<string> {
    const manifestBaseImage = validateSafeImageTag(manifest?.sandboxBuild?.baseImage, fallbackImage);
    if (manifest && options.targetImageBuilder) {
      let trustedWorkspaceDir = hostDir;
      if (options.targetsRoot) {
        try {
          trustedWorkspaceDir = resolveContainedPath(options.targetsRoot, target.targetId, {
            mustExist: true,
            allowRoot: false,
          });
        } catch {
          trustedWorkspaceDir = realpathSync(target.repoRoot);
        }
      } else {
        try {
          trustedWorkspaceDir = realpathSync(target.repoRoot);
        } catch {
          trustedWorkspaceDir = hostDir;
        }
      }
      try {
        const built = await options.targetImageBuilder.ensureTargetImage(trustedWorkspaceDir, manifest);
        if (!built.skippedReason || Boolean(manifest.sandboxBuild?.baseImage)) {
          return built.imageTag;
        }
      } catch {
        return manifestBaseImage;
      }
    }
    return manifestBaseImage;
  }

  async function resolveDeploymentEnvFile(
    target: DeploymentTarget,
    manifest: TargetManifest | null,
    hostDir: string,
  ): Promise<{ envFilePath?: string; tempDir?: string }> {
    if (options.targetsRepo && options.vaultCrypto) {
      const encrypted = await options.targetsRepo.getEncryptedEnv(target.orgId, target.targetId);
      if (encrypted) {
        const parsed = decryptTargetDotEnv(options.vaultCrypto, encrypted);
        if (parsed && parsed.normalizedText.length > 0) {
          const tempDir = mkdtempSync(path.join(os.tmpdir(), 'antflow-dep-env-'));
          try {
            chmodSync(tempDir, 0o700);
          } catch {
            // Best-effort on filesystems without POSIX chmod.
          }
          const envFilePath = path.join(tempDir, 'target.env');
          writeFileSync(envFilePath, parsed.normalizedText, { encoding: 'utf-8', mode: 0o600 });
          try {
            chmodSync(envFilePath, 0o600);
          } catch {
            // Best-effort on filesystems without POSIX chmod.
          }
          return { envFilePath, tempDir };
        }
      }
    }

    const envRel = manifest?.runtime.envFile ?? '.env.sandbox';
    const contained =
      resolveContainedEnvFilePath(hostDir, envRel) ??
      resolveContainedEnvFilePath(target.repoRoot, envRel);
    return contained ? { envFilePath: contained } : {};
  }

  async function start(target: DeploymentTarget, hostDir: string, variant: 'stable' | 'candidate', commitSha: string | null): Promise<Upstream> {
    const scope = createHash('sha256').update(key(target)).digest('hex').slice(0, 10);
    const containerName = `antflow-dep-${scope}-${variant}-${randomBytes(3).toString('hex')}`;
    const manifest = await resolveTargetManifest(target);
    const resolvedImage = await resolveDeploymentImage(target, manifest, hostDir);
    const { envFilePath, tempDir } = await resolveDeploymentEnvFile(target, manifest, hostDir);

    let containerId: string;
    try {
      containerId = await docker(buildDeploymentRunArgs({
        image: resolvedImage,
        containerName,
        hostDir,
        deployment: target.deployment,
        labels: { 'antflow.variant': variant, 'antflow.scope': scope },
        ...(envFilePath ? { envFilePath } : {}),
      }), 180_000);
    } catch (error) {
      if (tempDir) rmSync(tempDir, { recursive: true, force: true });
      throw error;
    }

    if (tempDir) {
      tempEnvDirs.set(containerId, tempDir);
    }

    const mapping = await docker(['port', containerId, `${target.deployment.port}/tcp`]).catch(async (error) => {
      await stopContainer({ url: new URL('http://127.0.0.1'), containerId, commitSha });
      throw error;
    });
    const hostPort = /127\.0\.0\.1:(\d+)/.exec(mapping)?.[1];
    if (!hostPort) {
      await stopContainer({ url: new URL('http://127.0.0.1'), containerId, commitSha });
      throw new ConflictError('Deployment container did not publish its port on 127.0.0.1');
    }
    const url = new URL(`http://127.0.0.1:${hostPort}`);
    await waitHealthy(url, target.deployment.healthPath, containerId);
    return { url, containerId, commitSha };
  }

  async function isAlive(upstream: Upstream) {
    try {
      return (await docker(['inspect', '-f', '{{.State.Running}}', upstream.containerId], 10_000)) === 'true';
    } catch {
      return false;
    }
  }

  return {
    ensureStable(target) {
      return serialize(target, async () => {
        const s = slot(target);
        if (s.stable && (await isAlive(s.stable))) return s.stable;
        const dir = realpathSync(target.repoRoot);
        const head = await git(dir, ['rev-parse', 'HEAD']).catch(() => null);
        s.stable = await start(target, dir, 'stable', head);
        return s.stable;
      });
    },
    startCandidate(target, worktreePath, commitSha) {
      return serialize(target, async () => {
        if (!/^[a-f0-9]{40}$/.test(commitSha)) throw new ValidationError('commitSha must be a 40-char hex git SHA');
        const dir = realpathSync(worktreePath);
        const head = await git(dir, ['rev-parse', 'HEAD']);
        if (head !== commitSha) throw new ConflictError(`Worktree HEAD ${head.slice(0, 12)} does not match the verified commit ${commitSha.slice(0, 12)}`);
        const dirty = await git(dir, ['status', '--porcelain', '--untracked-files=no']);
        if (dirty.length > 0) throw new ConflictError('Worktree has uncommitted tracked changes; refusing to deploy');
        const s = slot(target);
        await stopContainer(s.candidate);
        s.candidate = null;
        s.candidate = await start(target, dir, 'candidate', commitSha);
        return s.candidate;
      });
    },
    stopCandidate(target) {
      return serialize(target, async () => {
        const s = slot(target);
        await stopContainer(s.candidate);
        s.candidate = null;
      });
    },
    promoteCandidate(target) {
      return serialize(target, async () => {
        const s = slot(target);
        if (!s.candidate) throw new ConflictError('No running candidate to promote');
        const old = s.stable;
        s.stable = s.candidate;
        s.candidate = null;
        await stopContainer(old);
        return s.stable;
      });
    },
    current(target) {
      const s = running.get(key(target));
      return { stable: s?.stable ?? null, candidate: s?.candidate ?? null };
    },
    async stopAll() {
      const all = [...running.values()].flatMap((r) => [r.stable, r.candidate]);
      running.clear();
      await Promise.all(all.map(stopContainer));
      for (const [containerId] of [...tempEnvDirs.entries()]) {
        cleanupTempEnvForContainer(containerId);
      }
    },
    /** Boot: remove containers a previous backend process left behind. */
    async cleanupOrphans() {
      const ids = (await docker(['ps', '-aq', '--filter', `label=${DEPLOYMENT_LABEL}`], 15_000).catch(() => '')).split(/\s+/).filter(Boolean);
      if (ids.length > 0) await docker(['rm', '-f', ...ids], 30_000).catch(() => undefined);
    },
  };
}
