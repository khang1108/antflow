import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ForbiddenError, ValidationError } from '../core/errors';
import {
  targetLanguageSchema,
  targetManifestSchema,
  type TargetLanguage,
  type TargetManifest,
} from '../engine/contracts/types';
import { assertRepoRefIsNotInternal } from './targetRegistry';

const MAX_PIPELINE_YAML_BYTES = 32 * 1024;
const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const languageInputSchema = z
  .enum(['node_ts', 'node', 'typescript', 'javascript', 'python', 'py', 'other'])
  .transform((val): TargetLanguage => {
    if (val === 'node_ts' || val === 'node' || val === 'typescript' || val === 'javascript') {
      return 'node_ts';
    }
    if (val === 'python' || val === 'py') {
      return 'python';
    }
    return 'other';
  });

export const pipelineConfigSchema = z.object({
  version: z.literal(1).default(1),
  service: z.object({
    name: z.string().trim().min(1, 'service.name is required').max(120),
    language: languageInputSchema,
  }),
  build: z
    .object({
      install: z.string().trim().min(1).max(300).optional(),
      command: z.string().trim().min(1).max(300).optional(),
    })
    .optional(),
  run: z.object({
    command: z.string().trim().min(1, 'run.command is required').max(300),
    port: z.number().int().min(1).max(65535).optional(),
    healthcheck: z.string().trim().min(1).max(300).optional(),
  }),
  test: z.object({
    command: z.string().trim().min(1, 'test.command is required').max(300),
  }),
  gateway: z
    .object({
      upstreamUrl: z.string().trim().url('gateway.upstreamUrl must be a valid URL').max(500).optional(),
    })
    .optional(),
  skills: z
    .array(z.string().trim().min(1).max(80))
    .max(20)
    .optional(),
});

export type PipelineConfig = z.infer<typeof pipelineConfigSchema>;

function stripInlineYamlComment(rawValue: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < rawValue.length; i += 1) {
    const ch = rawValue[i]!;
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle && rawValue[i - 1] !== '\\') {
      inDouble = !inDouble;
      continue;
    }
    if (ch === '#' && !inSingle && !inDouble && (i === 0 || /\s/.test(rawValue[i - 1]!))) {
      return rawValue.slice(0, i).trim();
    }
  }
  return rawValue.trim();
}

function parseYamlScalar(raw: string, lineNumber: number): string | number | boolean {
  const cleaned = stripInlineYamlComment(raw);
  if (cleaned.startsWith('&') || cleaned.startsWith('*') || cleaned.startsWith('!')) {
    throw new ValidationError(
      `Line ${lineNumber}: YAML anchors, aliases, and custom tags are forbidden`,
    );
  }
  if (
    (cleaned.startsWith('"') && cleaned.endsWith('"') && cleaned.length >= 2) ||
    (cleaned.startsWith("'") && cleaned.endsWith("'") && cleaned.length >= 2)
  ) {
    const inner = cleaned.slice(1, -1);
    return cleaned.startsWith('"') ? inner.replace(/\\"/g, '"').replace(/\\\\/g, '\\') : inner;
  }
  if (cleaned === 'true') return true;
  if (cleaned === 'false') return false;
  if (/^-?\d+$/.test(cleaned)) {
    const num = Number.parseInt(cleaned, 10);
    if (Number.isSafeInteger(num)) return num;
  }
  return cleaned;
}

function parseInlineYamlList(raw: string, lineNumber: number): Array<string | number | boolean> {
  const inner = raw.slice(1, -1).trim();
  if (!inner) return [];
  return inner.split(',').map((item) => parseYamlScalar(item.trim(), lineNumber));
}

function assertSafeKey(key: string, lineNumber: number): void {
  if (!/^[A-Za-z0-9_-]+$/.test(key) || FORBIDDEN_PROTO_KEYS.has(key)) {
    throw new ValidationError(`Line ${lineNumber}: invalid or forbidden YAML key '${key}'`);
  }
}

/**
 * Deterministic, safe 2-level YAML subset parser tailored for AntFlow CI/CD pipeline specs.
 * Rejects anchors, aliases, custom tags, tabs, and prototype-polluting keys.
 */
export function parseSafePipelineYamlObject(yamlText: string): Record<string, unknown> {
  if (Buffer.byteLength(yamlText, 'utf8') > MAX_PIPELINE_YAML_BYTES) {
    throw new ValidationError('Pipeline YAML exceeds maximum size of 32 KB');
  }
  const trimmed = yamlText.trim();
  if (!trimmed) {
    throw new ValidationError('Pipeline YAML must not be empty');
  }

  if (trimmed.startsWith('{')) {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(trimmed);
    } catch {
      throw new ValidationError('Pipeline config starts with "{" but is not valid JSON');
    }
    if (!parsedJson || typeof parsedJson !== 'object' || Array.isArray(parsedJson)) {
      throw new ValidationError('Pipeline config root must be a mapping object');
    }
    return parsedJson as Record<string, unknown>;
  }

  const root: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
  const lines = yamlText.split(/\r?\n/);

  let currentSectionKey: string | null = null;
  let currentSectionMode: 'unknown' | 'map' | 'list' = 'unknown';
  let currentSectionIndent: number | null = null;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineNumber = idx + 1;
    const rawLine = lines[idx]!;
    if (/^\s*#/.test(rawLine) || rawLine.trim() === '' || rawLine.trim() === '---') {
      continue;
    }
    if (/^\t+/.test(rawLine) || /^ +\t/.test(rawLine)) {
      throw new ValidationError(`Line ${lineNumber}: use spaces instead of tabs for YAML indentation`);
    }

    const indentMatch = /^( *)/.exec(rawLine);
    const indent = indentMatch ? indentMatch[1]!.length : 0;
    const content = rawLine.slice(indent).trim();

    if (indent === 0) {
      currentSectionKey = null;
      currentSectionMode = 'unknown';
      currentSectionIndent = null;

      const colonIdx = content.indexOf(':');
      if (colonIdx <= 0) {
        throw new ValidationError(`Line ${lineNumber}: expected 'key: value' mapping`);
      }
      const key = content.slice(0, colonIdx).trim();
      assertSafeKey(key, lineNumber);
      const rest = stripInlineYamlComment(content.slice(colonIdx + 1));

      if (!rest) {
        currentSectionKey = key;
        currentSectionMode = 'unknown';
      } else if (rest.startsWith('[') && rest.endsWith(']')) {
        root[key] = parseInlineYamlList(rest, lineNumber);
      } else {
        root[key] = parseYamlScalar(rest, lineNumber);
      }
      continue;
    }

    if (!currentSectionKey) {
      throw new ValidationError(`Line ${lineNumber}: unexpected indentation without a parent section`);
    }
    if (currentSectionIndent === null) {
      currentSectionIndent = indent;
    } else if (indent !== currentSectionIndent) {
      throw new ValidationError(
        `Line ${lineNumber}: inconsistent indentation under '${currentSectionKey}' (expected ${currentSectionIndent} spaces)`,
      );
    }

    if (content.startsWith('- ') || content === '-') {
      if (currentSectionMode === 'map') {
        throw new ValidationError(
          `Line ${lineNumber}: cannot mix list items and key-value pairs under '${currentSectionKey}'`,
        );
      }
      currentSectionMode = 'list';
      if (!Array.isArray(root[currentSectionKey])) {
        root[currentSectionKey] = [];
      }
      const itemRaw = content === '-' ? '' : content.slice(2).trim();
      if (!itemRaw) {
        throw new ValidationError(`Line ${lineNumber}: empty list item under '${currentSectionKey}'`);
      }
      (root[currentSectionKey] as unknown[]).push(parseYamlScalar(itemRaw, lineNumber));
      continue;
    }

    if (currentSectionMode === 'list') {
      throw new ValidationError(
        `Line ${lineNumber}: cannot mix key-value pairs and list items under '${currentSectionKey}'`,
      );
    }
    currentSectionMode = 'map';
    if (!root[currentSectionKey] || typeof root[currentSectionKey] !== 'object') {
      root[currentSectionKey] = Object.create(null) as Record<string, unknown>;
    }
    const colonIdx = content.indexOf(':');
    if (colonIdx <= 0) {
      throw new ValidationError(
        `Line ${lineNumber}: expected 'key: value' under section '${currentSectionKey}'`,
      );
    }
    const childKey = content.slice(0, colonIdx).trim();
    assertSafeKey(childKey, lineNumber);
    const childRest = stripInlineYamlComment(content.slice(colonIdx + 1));
    if (childRest === '') {
      continue;
    }
    const sectionMap = root[currentSectionKey] as Record<string, unknown>;
    if (childRest.startsWith('[') && childRest.endsWith(']')) {
      sectionMap[childKey] = parseInlineYamlList(childRest, lineNumber);
    } else {
      sectionMap[childKey] = parseYamlScalar(childRest, lineNumber);
    }
  }

  for (const [k, v] of Object.entries(root)) {
    if (v === undefined) {
      delete root[k];
    }
  }
  return { ...root };
}

export function parsePipelineYaml(yamlText: string): PipelineConfig {
  const rawObj = parseSafePipelineYamlObject(yamlText);
  const parsed = pipelineConfigSchema.safeParse(rawObj);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const field = first?.path.length ? first.path.join('.') : 'pipelineYaml';
    throw new ValidationError(
      `Invalid pipeline YAML at '${field}': ${first?.message ?? 'schema validation failed'}`,
      parsed.error.issues,
    );
  }
  return parsed.data;
}

function formatYamlScalar(value: string): string {
  if (
    value === '' ||
    /[:#[\]{}&*!|>'"%@`]/.test(value) ||
    /^\s|\s$/.test(value) ||
    /^(true|false|null|~|-?\d+)$/i.test(value)
  ) {
    return JSON.stringify(value);
  }
  return value;
}

export function stringifyPipelineYaml(config: PipelineConfig): string {
  const lines: string[] = [
    'version: 1',
    'service:',
    `  name: ${formatYamlScalar(config.service.name)}`,
    `  language: ${config.service.language}`,
  ];

  if (config.build?.install || config.build?.command) {
    lines.push('', 'build:');
    if (config.build.install) {
      lines.push(`  install: ${formatYamlScalar(config.build.install)}`);
    }
    if (config.build.command) {
      lines.push(`  command: ${formatYamlScalar(config.build.command)}`);
    }
  }

  lines.push('', 'run:', `  command: ${formatYamlScalar(config.run.command)}`);
  if (config.run.port !== undefined) {
    lines.push(`  port: ${config.run.port}`);
  }
  if (config.run.healthcheck) {
    lines.push(`  healthcheck: ${formatYamlScalar(config.run.healthcheck)}`);
  }

  lines.push('', 'test:', `  command: ${formatYamlScalar(config.test.command)}`);

  if (config.gateway?.upstreamUrl) {
    lines.push('', 'gateway:', `  upstreamUrl: ${formatYamlScalar(config.gateway.upstreamUrl)}`);
  }

  const skills = config.skills && config.skills.length > 0 ? config.skills : ['owasp-deep'];
  lines.push('', 'skills:');
  for (const skill of skills) {
    lines.push(`  - ${formatYamlScalar(skill)}`);
  }

  return `${lines.join('\n')}\n`;
}

export function validateGatewayUpstreamUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new ValidationError(`gateway.upstreamUrl '${rawUrl}' is not a valid URL`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ForbiddenError('gateway.upstreamUrl must use https:// or http://');
  }
  if (parsed.username || parsed.password) {
    throw new ForbiddenError('Embedded credentials in gateway.upstreamUrl are forbidden');
  }
  assertRepoRefIsNotInternal(rawUrl);
  return parsed.toString().replace(/\/$/, '');
}

export function detectWorkspaceLockfiles(
  workspaceDir: string,
): TargetManifest['dependencyManifests'] {
  const manifests: TargetManifest['dependencyManifests'] = [];
  const candidates: Array<{
    ecosystem: 'npm' | 'pypi' | 'maven' | 'packagist';
    file: string;
  }> = [
    { ecosystem: 'npm', file: 'package-lock.json' },
    { ecosystem: 'pypi', file: 'poetry.lock' },
    { ecosystem: 'pypi', file: 'requirements.txt' },
    { ecosystem: 'packagist', file: 'composer.lock' },
    { ecosystem: 'maven', file: 'gradle.lockfile' },
    { ecosystem: 'maven', file: 'pom.xml' },
  ];
  const seenEcosystems = new Set<string>();
  for (const candidate of candidates) {
    if (seenEcosystems.has(candidate.ecosystem)) continue;
    if (existsSync(path.join(workspaceDir, candidate.file))) {
      manifests.push({ ecosystem: candidate.ecosystem, lockfilePath: candidate.file });
      seenEcosystems.add(candidate.ecosystem);
    }
  }
  return manifests;
}

function resolveHealthConfig(
  language: TargetLanguage,
  port: number | undefined,
  healthcheck: string | undefined,
): { healthUrl?: string; healthPath?: string; effectivePort?: number } {
  if (!healthcheck) {
    return { effectivePort: port };
  }
  if (healthcheck.startsWith('/')) {
    const effectivePort = port ?? (language === 'python' ? 8000 : 3000);
    return {
      healthUrl: `http://127.0.0.1:${effectivePort}${healthcheck}`,
      healthPath: healthcheck,
      effectivePort,
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(healthcheck);
  } catch {
    throw new ValidationError(
      "run.healthcheck must be a path starting with '/' (e.g. /healthz) or a valid loopback URL",
    );
  }
  if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1') {
    throw new ValidationError(
      "run.healthcheck URL must target loopback 'http://127.0.0.1:<port>/...'",
    );
  }
  const urlPort = parsed.port ? Number.parseInt(parsed.port, 10) : 80;
  return {
    healthUrl: parsed.toString(),
    healthPath: parsed.pathname || '/',
    effectivePort: port ?? urlPort,
  };
}

export interface CompilePipelineToManifestOptions {
  targetId: string;
  repoUrl: string;
  baseBranch: string;
  githubRepo?: string;
  displayNameOverride?: string;
  pipelineYaml: string;
  workspaceDir?: string;
  existingManifest?: TargetManifest;
}

export function compilePipelineYamlToManifest(options: CompilePipelineToManifestOptions): {
  config: PipelineConfig;
  canonicalYaml: string;
  manifest: TargetManifest;
} {
  const config = parsePipelineYaml(options.pipelineYaml);
  const displayName = options.displayNameOverride?.trim() || config.service.name;
  const language = config.service.language;

  const { healthUrl, healthPath, effectivePort } = resolveHealthConfig(
    language,
    config.run.port,
    config.run.healthcheck,
  );

  const upstreamUrl = config.gateway?.upstreamUrl
    ? validateGatewayUpstreamUrl(config.gateway.upstreamUrl)
    : undefined;

  const detectedLockfiles = options.workspaceDir
    ? detectWorkspaceLockfiles(options.workspaceDir)
    : (options.existingManifest?.dependencyManifests ?? []);

  const defaultSkillPacks =
    config.skills && config.skills.length > 0
      ? config.skills
      : ['owasp-deep', 'fintech-superapp-tt77', 'anti-scam-patterns'];

  const normalizedConfig: PipelineConfig = {
    ...config,
    service: {
      name: displayName,
      language,
    },
    ...(upstreamUrl ? { gateway: { upstreamUrl } } : { gateway: undefined }),
    skills: defaultSkillPacks,
  };

  const manifest = targetManifestSchema.parse({
    targetId: options.targetId,
    displayName,
    repoRef: options.repoUrl,
    ...(options.githubRepo ? { githubRepo: options.githubRepo } : {}),
    baseBranch: options.baseBranch,
    runtime: {
      language,
      startCommand: config.run.command,
      ...(healthUrl ? { healthUrl } : {}),
      testCommand: config.test.command,
      envFile: options.existingManifest?.runtime.envFile ?? '.env.sandbox',
    },
    ...(config.build?.install || config.build?.command
      ? {
          sandboxBuild: {
            ...(config.build.install ? { installCommand: config.build.install } : {}),
            ...(config.build.command ? { buildCommand: config.build.command } : {}),
          },
        }
      : {}),
    defaultSkillPacks,
    dependencyManifests: detectedLockfiles,
    ...(effectivePort && healthPath
      ? {
          deployment: {
            adapter: 'local_docker' as const,
            ...(config.build?.command ? { buildCommand: config.build.command } : {}),
            startCommand: config.run.command,
            port: effectivePort,
            healthPath,
            businessRoutes: options.existingManifest?.deployment?.businessRoutes ?? [],
          },
        }
      : options.existingManifest?.deployment
        ? { deployment: options.existingManifest.deployment }
        : {}),
    ...(upstreamUrl
      ? {
          production: {
            upstreamUrl,
            gatewayListenPort: options.existingManifest?.production?.gatewayListenPort ?? 4330,
            invariantProbes: options.existingManifest?.production?.invariantProbes ?? [],
          },
        }
      : {}),
    auditSchedule: options.existingManifest?.auditSchedule ?? 'off',
    ...(options.existingManifest?.sourceRoots ? { sourceRoots: options.existingManifest.sourceRoots } : {}),
    ...(options.existingManifest?.topology ? { topology: options.existingManifest.topology } : {}),
    ...(options.existingManifest?.statePaths?.length
      ? { statePaths: options.existingManifest.statePaths }
      : {}),
    ...(options.existingManifest?.invariantProbes?.length
      ? { invariantProbes: options.existingManifest.invariantProbes }
      : {}),
    ...(options.existingManifest?.notificationRoutes?.length
      ? { notificationRoutes: options.existingManifest.notificationRoutes }
      : {}),
  });

  return {
    config: normalizedConfig,
    canonicalYaml: stringifyPipelineYaml(normalizedConfig),
    manifest,
  };
}

export function manifestToPipelineYaml(manifest: TargetManifest): string {
  let port = manifest.deployment?.port;
  let healthcheck = manifest.deployment?.healthPath;
  if (!healthcheck && manifest.runtime.healthUrl) {
    try {
      const parsed = new URL(manifest.runtime.healthUrl);
      healthcheck = parsed.pathname || '/healthz';
      if (!port && parsed.port) {
        port = Number.parseInt(parsed.port, 10);
      }
    } catch {
      healthcheck = undefined;
    }
  }

  const defaultInstall =
    manifest.runtime.language === 'node_ts'
      ? 'npm ci'
      : manifest.runtime.language === 'python'
        ? 'pip install -r requirements.txt'
        : undefined;

  return stringifyPipelineYaml({
    version: 1,
    service: {
      name: manifest.displayName,
      language: targetLanguageSchema.parse(manifest.runtime.language),
    },
    ...(manifest.sandboxBuild?.installCommand || manifest.sandboxBuild?.buildCommand || defaultInstall
      ? {
          build: {
            ...(manifest.sandboxBuild?.installCommand ?? defaultInstall
              ? { install: manifest.sandboxBuild?.installCommand ?? defaultInstall }
              : {}),
            ...(manifest.sandboxBuild?.buildCommand
              ? { command: manifest.sandboxBuild.buildCommand }
              : {}),
          },
        }
      : {}),
    run: {
      command: manifest.runtime.startCommand,
      ...(port ? { port } : {}),
      ...(healthcheck ? { healthcheck } : {}),
    },
    test: {
      command: manifest.runtime.testCommand,
    },
    ...(manifest.production?.upstreamUrl
      ? { gateway: { upstreamUrl: manifest.production.upstreamUrl } }
      : {}),
    skills: [...manifest.defaultSkillPacks],
  });
}

/**
 * Inspects standard repository files (`package.json`, `pyproject.toml`, `requirements.txt`, `Dockerfile`)
 * to synthesize a deterministic starter CI/CD YAML when onboarding a repository without explicit YAML.
 */
export function inspectWorkspaceStarterYaml(workspaceDir: string, displayName: string): string {
  const pkgJsonPath = path.join(workspaceDir, 'package.json');
  const dockerfilePath = path.join(workspaceDir, 'Dockerfile');

  let exposedPort: number | undefined;
  if (existsSync(dockerfilePath)) {
    try {
      const rawDocker = readFileSync(dockerfilePath, 'utf-8');
      const exposeMatch = /^\s*EXPOSE\s+(\d{2,5})\b/im.exec(rawDocker);
      if (exposeMatch) {
        const p = Number.parseInt(exposeMatch[1]!, 10);
        if (p >= 1 && p <= 65535) exposedPort = p;
      }
    } catch {
      // Ignore unreadable Dockerfile
    }
  }

  if (existsSync(pkgJsonPath) || existsSync(path.join(workspaceDir, 'tsconfig.json'))) {
    let buildCmd: string | undefined;
    let startCmd = 'npm run start';
    let testCmd = 'npm test';
    const hasLock = existsSync(path.join(workspaceDir, 'package-lock.json'));
    try {
      const pkg = JSON.parse(readFileSync(pkgJsonPath, 'utf-8')) as {
        scripts?: Record<string, string>;
      };
      const scripts = pkg.scripts ?? {};
      if (typeof scripts.build === 'string' && scripts.build.trim()) {
        buildCmd = 'npm run build';
      }
      if (typeof scripts.start === 'string' && scripts.start.trim()) {
        startCmd = 'npm run start';
      } else if (typeof scripts.dev === 'string' && scripts.dev.trim()) {
        startCmd = 'npm run dev';
      }
      if (typeof scripts.test === 'string' && scripts.test.trim()) {
        testCmd = 'npm test';
      }
    } catch {
      // Fallback to defaults
    }
    return stringifyPipelineYaml({
      version: 1,
      service: { name: displayName, language: 'node_ts' },
      build: {
        install: hasLock ? 'npm ci' : 'npm install',
        ...(buildCmd ? { command: buildCmd } : {}),
      },
      run: {
        command: startCmd,
        port: exposedPort ?? 3000,
        healthcheck: '/healthz',
      },
      test: { command: testCmd },
      skills: ['owasp-deep', 'fintech-superapp-tt77', 'anti-scam-patterns'],
    });
  }

  if (
    existsSync(path.join(workspaceDir, 'pyproject.toml')) ||
    existsSync(path.join(workspaceDir, 'requirements.txt'))
  ) {
    const port = exposedPort ?? 8000;
    return stringifyPipelineYaml({
      version: 1,
      service: { name: displayName, language: 'python' },
      build: {
        install: existsSync(path.join(workspaceDir, 'requirements.txt'))
          ? 'pip install -r requirements.txt'
          : 'pip install .',
      },
      run: {
        command: `uvicorn app.main:app --host 0.0.0.0 --port ${port}`,
        port,
        healthcheck: '/healthz',
      },
      test: { command: 'pytest' },
      skills: ['owasp-deep', 'fintech-superapp-tt77', 'anti-scam-patterns'],
    });
  }

  return stringifyPipelineYaml({
    version: 1,
    service: { name: displayName, language: 'other' },
    run: { command: 'echo "unsupported runtime"' },
    test: { command: 'echo "no automated test runner"' },
    skills: ['owasp-deep'],
  });
}
