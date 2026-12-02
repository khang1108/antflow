import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ValidationError } from '../../core/errors';
import type { TargetLanguage, TargetManifest } from '../../contracts/types';
import { buildSafeChildEnv } from '../guardrails/secretRedactor';
import type { SandboxExecutor, SandboxRunOptions, SandboxServiceOptions } from './dockerSandbox';

const execFileAsync = promisify(execFile);

const DEFAULT_BASE_IMAGE = 'antflow-sandbox:latest';
const BUILD_TIMEOUT_MS = 120_000;
const SHELL_METACHAR_REGEX = /[;&|`$<>\\\r\n\0]/;
const SAFE_DOCKER_IMAGE_RE = /^[a-z0-9][a-z0-9._/-]{0,160}(?::[A-Za-z0-9._-]{1,80})?$/;

const ALL_DEPENDENCY_CANDIDATE_FILES = [
  'package.json',
  'package-lock.json',
  'npm-shrinkwrap.json',
  'requirements.txt',
  'pyproject.toml',
  'poetry.lock',
  'go.mod',
  'go.sum',
  'Cargo.toml',
  'Cargo.lock',
  'pom.xml',
  'build.gradle',
  'gradle.lockfile',
  'composer.json',
  'composer.lock',
] as const;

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

export function sanitizeSingleInstallCommand(rawCommand: string): string {
  const raw = rawCommand.trim();
  if (!raw) {
    throw new ValidationError('build.install command must not be empty');
  }
  if (SHELL_METACHAR_REGEX.test(raw)) {
    throw new ValidationError(
      'build.install must be a package-manager command without shell metacharacters',
    );
  }
  const tokens = raw.split(/\s+/).filter(Boolean);
  const bin = tokens[0];

  if (bin === 'npm') {
    const sub = tokens[1];
    if (sub !== 'ci' && sub !== 'install') {
      throw new ValidationError("npm install step must be 'npm ci' or 'npm install'");
    }
    const flags = new Set(tokens.slice(2));
    flags.add('--ignore-scripts');
    flags.add('--no-audit');
    flags.add('--no-fund');
    return ['npm', sub, ...flags].join(' ');
  }

  if (bin === 'pip' || bin === 'pip3') {
    if (tokens[1] !== 'install') {
      throw new ValidationError("pip install step must start with 'pip install'");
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

  if (bin === 'go') {
    if (tokens[1] !== 'mod' || tokens[2] !== 'download') {
      throw new ValidationError("Go install step must be 'go mod download'");
    }
    return ['go', 'mod', 'download', ...tokens.slice(3)].join(' ');
  }

  if (bin === 'cargo') {
    if (tokens[1] !== 'fetch') {
      throw new ValidationError("Rust install step must be 'cargo fetch'");
    }
    return ['cargo', 'fetch', ...tokens.slice(2)].join(' ');
  }

  if (bin === 'mvn') {
    if (tokens[1] !== 'dependency:go-offline') {
      throw new ValidationError("Maven install step must start with 'mvn dependency:go-offline'");
    }
    const flags = new Set(tokens.slice(2));
    flags.add('-B');
    return ['mvn', 'dependency:go-offline', ...flags].join(' ');
  }

  if (bin === 'composer') {
    if (tokens[1] !== 'install') {
      throw new ValidationError("Composer install step must start with 'composer install'");
    }
    const flags = new Set(tokens.slice(2));
    flags.add('--no-scripts');
    flags.add('--no-interaction');
    flags.add('--no-ansi');
    return ['composer', 'install', ...flags].join(' ');
  }

  throw new ValidationError(
    `Unsupported package manager '${bin ?? ''}' in build.install (allowed: npm, pip/pip3, go, cargo, mvn, composer)`,
  );
}

export function resolvePolyglotInstallCommands(input: {
  language: TargetLanguage;
  hasCustomBaseImage: boolean;
  explicitInstalls: readonly string[];
  depFileNames: ReadonlySet<string>;
}): string[] {
  if (input.language === 'other' && !input.hasCustomBaseImage) {
    return [];
  }

  if (input.explicitInstalls.length > 0) {
    return input.explicitInstalls.map((cmd) => sanitizeSingleInstallCommand(cmd));
  }

  const autoCommands: string[] = [];
  if (input.depFileNames.has('package.json')) {
    const hasLock =
      input.depFileNames.has('package-lock.json') || input.depFileNames.has('npm-shrinkwrap.json');
    autoCommands.push(
      hasLock
        ? 'npm ci --ignore-scripts --no-audit --no-fund'
        : 'npm install --ignore-scripts --no-audit --no-fund',
    );
  }
  if (input.depFileNames.has('requirements.txt')) {
    autoCommands.push(
      'python3 -m pip install --no-cache-dir --no-compile --target /opt/antflow-deps/site-packages -r requirements.txt',
    );
  }
  if (input.hasCustomBaseImage) {
    if (input.depFileNames.has('go.mod')) {
      autoCommands.push('go mod download');
    }
    if (input.depFileNames.has('Cargo.toml')) {
      autoCommands.push('cargo fetch');
    }
    if (input.depFileNames.has('pom.xml')) {
      autoCommands.push('mvn dependency:go-offline -B');
    }
    if (input.depFileNames.has('composer.json')) {
      autoCommands.push('composer install --no-scripts --no-interaction --no-ansi');
    }
  }
  return autoCommands;
}

export function computeTargetSandboxImageTag(input: {
  targetId: string;
  baseImage: string;
  language: TargetLanguage;
  installCommand?: string;
  installCommands?: readonly string[];
  dependencyFiles: ReadonlyArray<{ name: string; content: Buffer }>;
}): string {
  const steps =
    input.installCommands && input.installCommands.length > 0
      ? input.installCommands.join('\n')
      : (input.installCommand ?? '');
  const hash = createHash('sha256');
  hash.update(`v1\0${input.baseImage}\0${input.language}\0${steps}\0`);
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
  installCommand?: string;
  installCommands?: readonly string[];
  copiedFiles: readonly string[];
}): string {
  const steps =
    input.installCommands && input.installCommands.length > 0
      ? input.installCommands
      : input.installCommand
        ? [input.installCommand]
        : [];

  const lines: string[] = [
    `FROM ${input.baseImage}`,
    'USER 0:0',
    'RUN mkdir -p /opt/antflow-deps/app /opt/antflow-deps/site-packages /opt/antflow-deps/go /opt/antflow-deps/cargo',
    'ENV GOPATH=/opt/antflow-deps/go',
    'ENV GOMODCACHE=/opt/antflow-deps/go/pkg/mod',
    'ENV CARGO_HOME=/opt/antflow-deps/cargo',
    'WORKDIR /opt/antflow-deps/app',
  ];

  for (const fileName of input.copiedFiles) {
    lines.push(`COPY ${fileName} ./${fileName}`);
  }

  for (const cmd of steps) {
    lines.push(`RUN ${cmd}`);
  }

  lines.push(
    'ENV NODE_PATH=/opt/antflow-deps/app/node_modules',
    'ENV PYTHONPATH=/opt/antflow-deps/site-packages',
    'ENV PATH=/opt/antflow-deps/app/node_modules/.bin:/opt/antflow-deps/site-packages/bin:/opt/antflow-deps/go/bin:/opt/antflow-deps/cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin',
    'ENV HOME=/tmp',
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
 * Phase-1 Isolated Builder: builds & caches a per-target polyglot dependency image keyed by
 * SHA-256(baseImage + installCommands + all lockfiles) with `--ignore-scripts`, keeping Phase-2
 * PoC containers strictly `--network=none --read-only` without `/workspace` bind-mount shadowing.
 */
export class TargetSandboxImageBuilder {
  private readonly baseImage: string;
  private readonly dockerExec: DockerCliExecFn;
  private readonly timeoutMs: number;
  private readonly inFlightBuilds = new Map<string, Promise<TargetImageBuildResult>>();
  private readonly verifiedImageTags = new Set<string>();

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
    const customBaseImage = manifest.sandboxBuild?.baseImage?.trim();
    if (
      customBaseImage &&
      (!SAFE_DOCKER_IMAGE_RE.test(customBaseImage) || customBaseImage.includes('..'))
    ) {
      throw new ValidationError(`Unsafe Docker base image '${customBaseImage}'`);
    }
    const effectiveBaseImage = customBaseImage || this.baseImage;
    const hasCustomBaseImage = Boolean(customBaseImage);

    if (language === 'other' && !hasCustomBaseImage) {
      return {
        imageTag: effectiveBaseImage,
        cacheHit: false,
        built: false,
        durationMs: Date.now() - startedAt,
        skippedReason: 'unsupported_language',
      };
    }

    const depFiles: Array<{ name: string; fullPath: string; content: Buffer }> = [];
    for (const candidate of ALL_DEPENDENCY_CANDIDATE_FILES) {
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
        imageTag: effectiveBaseImage,
        cacheHit: false,
        built: false,
        durationMs: Date.now() - startedAt,
        skippedReason: 'no_dependency_manifest',
      };
    }

    const explicitInstalls =
      manifest.sandboxBuild?.installCommands && manifest.sandboxBuild.installCommands.length > 0
        ? manifest.sandboxBuild.installCommands
        : manifest.sandboxBuild?.installCommand
          ? [manifest.sandboxBuild.installCommand]
          : [];

    const depFileNames = new Set<string>(depFiles.map((f) => f.name));
    const installCommands = resolvePolyglotInstallCommands({
      language,
      hasCustomBaseImage,
      explicitInstalls,
      depFileNames,
    });

    if (installCommands.length === 0) {
      return {
        imageTag: effectiveBaseImage,
        cacheHit: false,
        built: false,
        durationMs: Date.now() - startedAt,
        skippedReason: 'no_dependency_manifest',
      };
    }

    const imageTag = computeTargetSandboxImageTag({
      targetId: manifest.targetId,
      baseImage: effectiveBaseImage,
      language,
      installCommands,
      dependencyFiles: depFiles.map((f) => ({ name: f.name, content: f.content })),
    });

    if (this.verifiedImageTags.has(imageTag)) {
      return {
        imageTag,
        cacheHit: true,
        built: false,
        durationMs: Date.now() - startedAt,
      };
    }

    const existingInFlight = this.inFlightBuilds.get(imageTag);
    if (existingInFlight) {
      return existingInFlight;
    }

    const task = this.inspectOrBuild(
      imageTag,
      effectiveBaseImage,
      language,
      installCommands,
      depFiles,
      startedAt,
    );
    this.inFlightBuilds.set(imageTag, task);
    try {
      return await task;
    } finally {
      this.inFlightBuilds.delete(imageTag);
    }
  }

  private async inspectOrBuild(
    imageTag: string,
    effectiveBaseImage: string,
    language: TargetLanguage,
    installCommands: readonly string[],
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
        imageTag: effectiveBaseImage,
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
      this.verifiedImageTags.add(imageTag);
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
        baseImage: effectiveBaseImage,
        language,
        installCommands,
        copiedFiles: depFiles.map((f) => f.name),
      });
      writeFileSync(path.join(buildContextDir, 'Dockerfile'), dockerfileContent, 'utf-8');

      await this.dockerExec(['build', '--pull=false', '-t', imageTag, '.'], {
        cwd: buildContextDir,
        env: safeEnv,
        timeoutMs: this.timeoutMs,
      });
      this.verifiedImageTags.add(imageTag);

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
 * from `trustedWorkspaceDir` (when provided) or `options.hostWorkdir`, falling back cleanly
 * to the base executor when skipped, unavailable, or when an offline Docker build fails.
 */
export function bindSandboxToTargetBuilder(
  sandbox: SandboxExecutor,
  imageBuilder: TargetSandboxImageBuilder | undefined,
  manifest: TargetManifest,
  trustedWorkspaceDir?: string,
): SandboxExecutor {
  if (!imageBuilder) return sandbox;
  /** The target's cached runtime image for `hostWorkdir`, or undefined for the default image. */
  async function targetImage(hostWorkdir: string): Promise<string | undefined> {
    try {
      const prepared = await imageBuilder!.ensureTargetImage(trustedWorkspaceDir ?? hostWorkdir, manifest);
      const useCustomTag = !prepared.skippedReason || Boolean(manifest.sandboxBuild?.baseImage);
      return useCustomTag ? prepared.imageTag : undefined;
    } catch (error) {
      if (error instanceof ValidationError) {
        throw error;
      }
      return undefined;
    }
  }
  const startService = sandbox.startService?.bind(sandbox);
  return {
    ...(sandbox.createSystemNetwork ? { createSystemNetwork: sandbox.createSystemNetwork.bind(sandbox) } : {}),
    checkHealth: () => sandbox.checkHealth(),
    async run(options: SandboxRunOptions) {
      if (options.image) {
        return sandbox.run(options);
      }
      const image = await targetImage(options.hostWorkdir);
      return sandbox.run({ ...options, ...(image ? { image } : {}) });
    },
    ...(startService
      ? {
          async startService(options: SandboxServiceOptions) {
            if (options.image) return startService(options);
            const image = await targetImage(options.hostWorkdir);
            return startService({ ...options, ...(image ? { image } : {}) });
          },
        }
      : {}),
  };
}
