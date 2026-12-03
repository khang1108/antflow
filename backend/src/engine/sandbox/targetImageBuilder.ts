import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { ValidationError } from '../../core/errors';
import {
  npmPackageNameSchema,
  SAFE_DOCKER_IMAGE_RE,
  validateInstallCommand,
} from '../../contracts/environmentPlan';
import type { TargetLanguage, TargetManifest } from '../../contracts/types';
import { buildSafeChildEnv } from '../guardrails/secretRedactor';
import type { SandboxExecutor, SandboxRunOptions, SandboxServiceOptions } from './dockerSandbox';

const execFileAsync = promisify(execFile);

const DEFAULT_BASE_IMAGE = 'antflow-sandbox:latest';
/** A monorepo installs every workspace's dependencies at once; the image is cached afterwards. */
const BUILD_TIMEOUT_MS = 600_000;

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

const DEPENDENCY_FILE_NAMES = new Set<string>(ALL_DEPENDENCY_CANDIDATE_FILES);
/** Where nested manifests are looked for: deep enough for `apps/web` or `services/api/v2`, never into installed trees. */
const MAX_MANIFEST_DEPTH = 4;
const MAX_DEPENDENCY_FILES = 64;
const SKIPPED_DIRS = new Set(['node_modules', 'vendor', 'target', 'dist', 'build', 'out', 'coverage', '__pycache__']);
/** A relative path safe on a Dockerfile COPY line and inside a generated shell step. */
const SAFE_REL_PATH_RE = /^[A-Za-z0-9_@+-][A-Za-z0-9._@+-]*(?:\/[A-Za-z0-9_@+-][A-Za-z0-9._@+-]*)*$/;
const DEPS_APP_DIR = '/opt/antflow-deps/app';
const CONTAINER_WORKSPACE = '/workspace';

export interface DependencyFile {
  /** POSIX path relative to the repository root, e.g. `package.json` or `packages/backend/package.json`. */
  name: string;
  fullPath: string;
  content: Buffer;
}

/**
 * Every dependency manifest in the repository, the root first: monorepo workspaces
 * (`packages/backend/package.json`) declare dependencies the root install must see. Symlinks,
 * hidden folders, installed trees and names unsafe on a Dockerfile line are skipped.
 */
export function discoverDependencyFiles(workspaceDir: string): DependencyFile[] {
  const found: DependencyFile[] = [];
  const walk = (relDir: string, depth: number) => {
    let entries: string[];
    try {
      entries = readdirSync(path.join(workspaceDir, relDir)).sort();
    } catch {
      return;
    }
    const dirs: string[] = [];
    for (const entry of entries) {
      if (found.length >= MAX_DEPENDENCY_FILES) return;
      const rel = relDir ? `${relDir}/${entry}` : entry;
      let stat;
      try {
        stat = lstatSync(path.join(workspaceDir, rel));
      } catch {
        continue;
      }
      if (stat.isSymbolicLink()) continue;
      if (stat.isFile() && DEPENDENCY_FILE_NAMES.has(entry) && SAFE_REL_PATH_RE.test(rel)) {
        found.push({ name: rel, fullPath: path.join(workspaceDir, rel), content: readFileSync(path.join(workspaceDir, rel)) });
      } else if (stat.isDirectory() && !entry.startsWith('.') && !SKIPPED_DIRS.has(entry)) {
        dirs.push(rel);
      }
    }
    if (depth >= MAX_MANIFEST_DEPTH) return;
    for (const dir of dirs) walk(dir, depth + 1);
  };
  walk('', 0);
  return found;
}

/** Folders below the root that hold a manifest: the workspaces of a monorepo. */
function nestedPackageDirs(copiedFiles: readonly string[]): string[] {
  return [...new Set(copiedFiles.filter((name) => name.includes('/')).map((name) => path.posix.dirname(name)))].sort();
}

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
  const result = validateInstallCommand(rawCommand);
  if (!result.ok) {
    throw new ValidationError(result.reason);
  }
  return result.sanitized;
}

function normalizeAllowScripts(raw?: readonly string[]): string[] {
  if (!raw || raw.length === 0) {
    return [];
  }
  const validated = new Set<string>();
  for (const entry of raw) {
    const parsed = npmPackageNameSchema.safeParse(entry);
    if (!parsed.success) {
      const reason = parsed.error.issues[0]?.message ?? 'invalid npm package name';
      throw new ValidationError(`Invalid allowScripts package '${entry}': ${reason}`);
    }
    validated.add(parsed.data);
  }
  return [...validated].sort();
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
  allowScripts?: readonly string[];
  dependencyFiles: ReadonlyArray<{ name: string; content: Buffer }>;
}): string {
  const steps =
    input.installCommands && input.installCommands.length > 0
      ? input.installCommands.join('\n')
      : (input.installCommand ?? '');
  const validatedAllowScripts = normalizeAllowScripts(input.allowScripts);
  const hash = createHash('sha256');
  hash.update(`v2\0${input.baseImage}\0${input.language}\0${steps}\0`);
  for (const file of input.dependencyFiles) {
    hash.update(`${file.name}\0`);
    hash.update(file.content);
    hash.update('\0');
  }
  if (validatedAllowScripts.length > 0) {
    hash.update(`allowScripts\0${validatedAllowScripts.join(',')}\0`);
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
  allowScripts?: readonly string[];
  copiedFiles: readonly string[];
}): string {
  const steps =
    input.installCommands && input.installCommands.length > 0
      ? input.installCommands
      : input.installCommand
        ? [input.installCommand]
        : [];
  const validatedAllowScripts = normalizeAllowScripts(input.allowScripts);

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
    if (!SAFE_REL_PATH_RE.test(fileName)) {
      throw new ValidationError(`Unsafe dependency manifest path '${fileName}'`);
    }
    lines.push(`COPY ${fileName} ./${fileName}`);
  }

  for (const cmd of steps) {
    lines.push(`RUN ${cmd}`);
  }

  if (
    validatedAllowScripts.length > 0 &&
    (steps.some((s) => s.startsWith('npm ')) ||
      input.copiedFiles.some((f) => path.posix.basename(f) === 'package.json'))
  ) {
    lines.push(`RUN npm rebuild -- ${validatedAllowScripts.join(' ')}`);
  }

  const workspaces = nestedPackageDirs(input.copiedFiles);
  if (workspaces.length > 0) {
    // A workspace install links `node_modules/<pkg>` to `packages/<pkg>`, which holds only its
    // manifest here. Point those links at the source mounted at /workspace when the target runs.
    lines.push(
      `RUN [ ! -d node_modules ] || find node_modules -maxdepth 2 -type l | while read -r link; do target="$(readlink -f "$link")"; case "$target" in ${DEPS_APP_DIR}/node_modules/*) ;; ${DEPS_APP_DIR}/*) ln -sfn "${CONTAINER_WORKSPACE}/\${target#${DEPS_APP_DIR}/}" "$link" ;; esac; done`,
    );
  }
  // Dependencies a workspace could not hoist stay in its own node_modules.
  const nodePath = [`${DEPS_APP_DIR}/node_modules`, ...workspaces.map((dir) => `${DEPS_APP_DIR}/${dir}/node_modules`)].join(':');

  lines.push(
    `ENV NODE_PATH=${nodePath}`,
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
    const allowScripts = normalizeAllowScripts(manifest.sandboxBuild?.allowScripts);

    if (language === 'other' && !hasCustomBaseImage) {
      return {
        imageTag: effectiveBaseImage,
        cacheHit: false,
        built: false,
        durationMs: Date.now() - startedAt,
        skippedReason: 'unsupported_language',
      };
    }

    const depFiles = discoverDependencyFiles(workspaceDir);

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

    // Default installs run at the root, so only root manifests choose them.
    const depFileNames = new Set<string>(depFiles.filter((f) => !f.name.includes('/')).map((f) => f.name));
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
      allowScripts,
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
      allowScripts,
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
    allowScripts: readonly string[],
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
          const destination = path.join(buildContextDir, file.name);
          mkdirSync(path.dirname(destination), { recursive: true });
          copyFileSync(file.fullPath, destination);
        }
      }

      const dockerfileContent = renderTargetDepsDockerfile({
        baseImage: effectiveBaseImage,
        language,
        installCommands,
        allowScripts,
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
