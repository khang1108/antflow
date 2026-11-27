import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ValidationError } from '../../core/errors';
import type { TargetLanguage, TargetManifest } from '../contracts/types';
import { buildSafeChildEnv } from '../guardrails/secretRedactor';
import type { SandboxExecutor, SandboxRunOptions } from './dockerSandbox';

const execFileAsync = promisify(execFile);

const DEFAULT_BASE_IMAGE = 'antflow-sandbox:latest';
const BUILD_TIMEOUT_MS = 120_000;
const SHELL_METACHAR_REGEX = /[;&|`$<>\\\r\n\0]/;

const DEPENDENCY_CANDIDATE_FILES: Record<TargetLanguage, readonly string[]> = {
  node_ts: ['package.json', 'package-lock.json', 'npm-shrinkwrap.json'],
  python: ['requirements.txt', 'pyproject.toml', 'poetry.lock'],
  other: [],
};

export interface TargetImageBuildResult {
  imageTag: string;
  cacheHit: boolean;
  built: boolean;
  durationMs: number;
  skippedReason?: 'unsupported_language' | 'no_dependency_manifest' | 'docker_unavailable';
}

export type DockerCliExecFn = (
  args: string[],
  options: { cwd: string; env: Record<string, string>; timeoutMs: number },
) => Promise<{ stdout: string; stderr: string }>;

async function defaultDockerExec(
  args: string[],
  options: { cwd: string; env: Record<string, string>; timeoutMs: number },
): Promise<{ stdout: string; stderr: string }> {
  const { stdout, stderr } = await execFileAsync('docker', args, {
    cwd: options.cwd,
    env: options.env,
    timeout: options.timeoutMs,
    maxBuffer: 8 * 1024 * 1024,
    encoding: 'utf8',
  });
  return { stdout, stderr };
}

export function sanitizeInstallCommand(
  language: TargetLanguage,
  customInstall: string | undefined,
  hasPackageLock: boolean,
  hasRequirementsTxt: boolean,
): string | null {
  if (language === 'other') return null;

  const raw = customInstall?.trim();
  if (raw) {
    if (SHELL_METACHAR_REGEX.test(raw)) {
      throw new ValidationError(
        'build.install must be a single package-manager command without shell metacharacters',
      );
    }
    const tokens = raw.split(/\s+/).filter(Boolean);
    const bin = tokens[0];
    if (language === 'node_ts') {
      if (bin !== 'npm') {
        throw new ValidationError("For node_ts targets, build.install must start with 'npm'");
      }
      const sub = tokens[1];
      if (sub !== 'ci' && sub !== 'install') {
        throw new ValidationError("build.install for node_ts must be 'npm ci' or 'npm install'");
      }
      const flags = new Set(tokens.slice(2));
      flags.add('--ignore-scripts');
      flags.add('--no-audit');
      flags.add('--no-fund');
      return ['npm', sub, ...flags].join(' ');
    }
    if (language === 'python') {
      if (bin !== 'pip' && bin !== 'pip3') {
        throw new ValidationError("For python targets, build.install must start with 'pip' or 'pip3'");
      }
      if (tokens[1] !== 'install') {
        throw new ValidationError("build.install for python must start with 'pip install'");
      }
      return [
        'python3',
        '-m',
        'pip',
        'install',
        '--no-cache-dir',
        '--no-compile',
        '--target',
        '/opt/antflow-deps/site-packages',
        ...tokens.slice(2),
      ].join(' ');
    }
  }

  if (language === 'node_ts') {
    return hasPackageLock
      ? 'npm ci --ignore-scripts --no-audit --no-fund'
      : 'npm install --ignore-scripts --no-audit --no-fund';
  }
  if (language === 'python') {
    if (hasRequirementsTxt) {
      return 'python3 -m pip install --no-cache-dir --no-compile --target /opt/antflow-deps/site-packages -r requirements.txt';
    }
    return null;
  }
  return null;
}

export function computeTargetSandboxImageTag(input: {
  targetId: string;
  baseImage: string;
  language: TargetLanguage;
  installCommand: string;
  dependencyFiles: ReadonlyArray<{ name: string; content: Buffer }>;
}): string {
  const hash = createHash('sha256');
  hash.update(`v1\0${input.baseImage}\0${input.language}\0${input.installCommand}\0`);
  for (const file of input.dependencyFiles) {
    hash.update(`${file.name}\0`);
    hash.update(file.content);
    hash.update('\0');
  }
  const digest12 = hash.digest('hex').slice(0, 12);
  const safeTarget = input.targetId.replace(/[^a-z0-9_.-]/gi, '-').toLowerCase().slice(0, 60);
  return `antflow-target-${safeTarget}:${digest12}`;
}

export function renderTargetDepsDockerfile(input: {
  baseImage: string;
  language: TargetLanguage;
  installCommand: string;
  copiedFiles: readonly string[];
}): string {
  const lines: string[] = [
    `FROM ${input.baseImage}`,
    'USER 0:0',
    'RUN mkdir -p /opt/antflow-deps/app /opt/antflow-deps/site-packages',
    'WORKDIR /opt/antflow-deps/app',
  ];

  for (const fileName of input.copiedFiles) {
    lines.push(`COPY ${fileName} ./${fileName}`);
  }

  if (input.language === 'node_ts') {
    lines.push(
      `RUN ${input.installCommand}`,
      'ENV NODE_PATH=/opt/antflow-deps/app/node_modules',
      'ENV PATH=/opt/antflow-deps/app/node_modules/.bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
      'ENV HOME=/tmp',
    );
  } else if (input.language === 'python') {
    lines.push(
      `RUN ${input.installCommand}`,
      'ENV PYTHONPATH=/opt/antflow-deps/site-packages',
      'ENV PATH=/opt/antflow-deps/site-packages/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
      'ENV HOME=/tmp',
    );
  }

  lines.push(
    'RUN chown -R 65534:65534 /opt/antflow-deps && chmod -R a+rX /opt/antflow-deps',
    'USER 65534:65534',
    'WORKDIR /workspace',
  );

  return `${lines.join('\n')}\n`;
}

export interface TargetSandboxImageBuilderOptions {
  baseImage?: string;
  dockerExec?: DockerCliExecFn;
  timeoutMs?: number;
}

/**
 * Phase-1 Isolated Builder: builds & caches a per-target dependency image keyed by
 * SHA-256(lockfiles + install config) with `--ignore-scripts`, keeping Phase-2 PoC
 * containers strictly `--network=none --read-only` without bind-mount shadowing.
 */
export class TargetSandboxImageBuilder {
  private readonly baseImage: string;
  private readonly dockerExec: DockerCliExecFn;
  private readonly timeoutMs: number;
  private readonly inFlightBuilds = new Map<string, Promise<TargetImageBuildResult>>();

  constructor(options: TargetSandboxImageBuilderOptions = {}) {
    this.baseImage = options.baseImage ?? DEFAULT_BASE_IMAGE;
    this.dockerExec = options.dockerExec ?? defaultDockerExec;
    this.timeoutMs = options.timeoutMs ?? BUILD_TIMEOUT_MS;
  }

  async ensureTargetImage(
    workspaceDir: string,
    manifest: TargetManifest,
  ): Promise<TargetImageBuildResult> {
    const startedAt = Date.now();
    const language = manifest.runtime.language;

    if (language === 'other') {
      return {
        imageTag: this.baseImage,
        cacheHit: false,
        built: false,
        durationMs: Date.now() - startedAt,
        skippedReason: 'unsupported_language',
      };
    }

    const depCandidates = DEPENDENCY_CANDIDATE_FILES[language];
    const depFiles: Array<{ name: string; fullPath: string; content: Buffer }> = [];
    for (const candidate of depCandidates) {
      const fullPath = path.join(workspaceDir, candidate);
      try {
        const stat = lstatSync(fullPath);
        if (stat.isFile() && !stat.isSymbolicLink()) {
          depFiles.push({
            name: candidate,
            fullPath,
            content: readFileSync(fullPath),
          });
        }
      } catch {
        // File absent; skip
      }
    }

    if (depFiles.length === 0) {
      return {
        imageTag: this.baseImage,
        cacheHit: false,
        built: false,
        durationMs: Date.now() - startedAt,
        skippedReason: 'no_dependency_manifest',
      };
    }

    const hasPackageLock = depFiles.some((f) => f.name === 'package-lock.json' || f.name === 'npm-shrinkwrap.json');
    const hasRequirementsTxt = depFiles.some((f) => f.name === 'requirements.txt');
    const installCommand = sanitizeInstallCommand(
      language,
      manifest.sandboxBuild?.installCommand,
      hasPackageLock,
      hasRequirementsTxt,
    );

    if (!installCommand) {
      return {
        imageTag: this.baseImage,
        cacheHit: false,
        built: false,
        durationMs: Date.now() - startedAt,
        skippedReason: 'no_dependency_manifest',
      };
    }

    const imageTag = computeTargetSandboxImageTag({
      targetId: manifest.targetId,
      baseImage: this.baseImage,
      language,
      installCommand,
      dependencyFiles: depFiles.map((f) => ({ name: f.name, content: f.content })),
    });

    const existingInFlight = this.inFlightBuilds.get(imageTag);
    if (existingInFlight) {
      return existingInFlight;
    }

    const task = this.inspectOrBuild(imageTag, language, installCommand, depFiles, startedAt);
    this.inFlightBuilds.set(imageTag, task);
    try {
      return await task;
    } finally {
      this.inFlightBuilds.delete(imageTag);
    }
  }

  private async inspectOrBuild(
    imageTag: string,
    language: TargetLanguage,
    installCommand: string,
    depFiles: ReadonlyArray<{ name: string; fullPath: string }>,
    startedAt: number,
  ): Promise<TargetImageBuildResult> {
    const safeEnv = buildSafeChildEnv();

    try {
      await this.dockerExec(['info'], {
        cwd: os.tmpdir(),
        env: safeEnv,
        timeoutMs: 5_000,
      });
    } catch {
      return {
        imageTag: this.baseImage,
        cacheHit: false,
        built: false,
        durationMs: Date.now() - startedAt,
        skippedReason: 'docker_unavailable',
      };
    }

    try {
      await this.dockerExec(['image', 'inspect', imageTag], {
        cwd: os.tmpdir(),
        env: safeEnv,
        timeoutMs: 5_000,
      });
      return {
        imageTag,
        cacheHit: true,
        built: false,
        durationMs: Date.now() - startedAt,
      };
    } catch {
      // Cache miss — proceed to isolated build context
    }

    const buildContextDir = mkdtempSync(path.join(os.tmpdir(), 'antflow-imgbuild-'));
    try {
      mkdirSync(buildContextDir, { recursive: true });
      for (const file of depFiles) {
        if (existsSync(file.fullPath)) {
          copyFileSync(file.fullPath, path.join(buildContextDir, file.name));
        }
      }

      const dockerfileContent = renderTargetDepsDockerfile({
        baseImage: this.baseImage,
        language,
        installCommand,
        copiedFiles: depFiles.map((f) => f.name),
      });
      writeFileSync(path.join(buildContextDir, 'Dockerfile'), dockerfileContent, 'utf-8');

      await this.dockerExec(['build', '--pull=false', '-t', imageTag, '.'], {
        cwd: buildContextDir,
        env: safeEnv,
        timeoutMs: this.timeoutMs,
      });

      return {
        imageTag,
        cacheHit: false,
        built: true,
        durationMs: Date.now() - startedAt,
      };
    } finally {
      rmSync(buildContextDir, { recursive: true, force: true });
    }
  }
}

/**
 * Wraps a `SandboxExecutor` so every run resolves the lockfile-addressed target image
 * for `options.hostWorkdir` (falling back to the executor's base image if skipped/unavailable).
 */
export function bindSandboxToTargetBuilder(
  sandbox: SandboxExecutor,
  imageBuilder: TargetSandboxImageBuilder | undefined,
  manifest: TargetManifest,
): SandboxExecutor {
  if (!imageBuilder) return sandbox;
  return {
    checkHealth: () => sandbox.checkHealth(),
    async run(options: SandboxRunOptions) {
      if (options.image) {
        return sandbox.run(options);
      }
      const prepared = await imageBuilder.ensureTargetImage(options.hostWorkdir, manifest);
      const useCustomTag = !prepared.skippedReason;
      return sandbox.run({
        ...options,
        ...(useCustomTag ? { image: prepared.imageTag } : {}),
      });
    },
  };
}
