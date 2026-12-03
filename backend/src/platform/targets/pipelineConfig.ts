import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { ForbiddenError, ValidationError } from '../../core/errors';
import {
  npmPackageNameSchema,
  SAFE_DOCKER_IMAGE_RE,
  sidecarServiceSpecSchema,
} from '../../contracts/environmentPlan';
import {
  targetManifestSchema,
  type TargetEcosystem,
  type TargetLanguage,
  type TargetManifest,
} from '../../contracts/types';
import { assertRepoRefIsNotInternal } from './targetRegistry';

const MAX_PIPELINE_YAML_BYTES = 32 * 1024;
const FORBIDDEN_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
export { SAFE_DOCKER_IMAGE_RE };

export const pipelineLanguageInputSchema = z
  .enum([
    'auto',
    'polyglot',
    'node_ts',
    'node',
    'typescript',
    'javascript',
    'python',
    'py',
    'go',
    'golang',
    'java',
    'rust',
    'php',
    'other',
  ])
  .default('auto')
  .transform((val) => {
    if (val === 'node_ts' || val === 'node' || val === 'typescript' || val === 'javascript') {
      return 'node_ts' as const;
    }
    if (val === 'python' || val === 'py') {
      return 'python' as const;
    }
    if (val === 'go' || val === 'golang') {
      return 'go' as const;
    }
    return val;
  });

export type PipelineDeclaredLanguage = z.infer<typeof pipelineLanguageInputSchema>;

export const pipelineConfigSchema = z.object({
  version: z.literal(1).default(1),
  service: z.object({
    name: z.string().trim().min(1, 'service.name is required').max(120),
    language: pipelineLanguageInputSchema,
  }),
  build: z
    .object({
      image: z
        .string()
        .trim()
        .min(1)
        .max(200)
        .refine(
          (img) => SAFE_DOCKER_IMAGE_RE.test(img) && !img.includes('..'),
          'build.image must be a valid Docker image reference (e.g. antflow-sandbox:latest or golang:1.23-bookworm)',
        )
        .optional(),
      install: z
        .union([
          z.string().trim().min(1).max(300),
          z.array(z.string().trim().min(1).max(300)).min(1).max(10),
        ])
        .optional(),
      allowScripts: z.array(npmPackageNameSchema).max(20).optional(),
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
      upstreamUrl: z
        .string()
        .trim()
        .url('gateway.upstreamUrl must be a valid URL')
        .max(500)
        .optional(),
    })
    .optional(),
  services: z
    .array(sidecarServiceSpecSchema)
    .max(5)
    .refine(
      (svcs) => new Set(svcs.map((s) => s.kind)).size === svcs.length,
      'Duplicate sidecar service kind',
    )
    .optional(),
  skills: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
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
 * Deterministic, safe YAML subset parser tailored for AntFlow CI/CD pipeline specs.
 * Supports top-level scalars/lists, 2nd-level section maps/lists, and 3rd-level block
 * lists under section keys (e.g. `build:\n  install:\n    - npm ci\n    - pip install ...`).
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
  let pendingChildListKey: string | null = null;
  let pendingChildListIndent: number | null = null;
  let currentListItemObj: Record<string, unknown> | null = null;
  let currentListItemChildIndent: number | null = null;

  for (let idx = 0; idx < lines.length; idx += 1) {
    const lineNumber = idx + 1;
    const rawLine = lines[idx]!;
    if (/^\s*#/.test(rawLine) || rawLine.trim() === '' || rawLine.trim() === '---') {
      continue;
    }
    if (/^\t+/.test(rawLine) || /^ +\t/.test(rawLine)) {
      throw new ValidationError(
        `Line ${lineNumber}: use spaces instead of tabs for YAML indentation`,
      );
    }

    const indentMatch = /^( *)/.exec(rawLine);
    const indent = indentMatch ? indentMatch[1]!.length : 0;
    const content = rawLine.slice(indent).trim();

    if (indent === 0) {
      currentSectionKey = null;
      currentSectionMode = 'unknown';
      currentSectionIndent = null;
      pendingChildListKey = null;
      pendingChildListIndent = null;
      currentListItemObj = null;
      currentListItemChildIndent = null;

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
      throw new ValidationError(
        `Line ${lineNumber}: unexpected indentation without a parent section`,
      );
    }

    if (
      pendingChildListKey &&
      currentSectionMode === 'map' &&
      currentSectionIndent !== null &&
      indent > currentSectionIndent
    ) {
      if (pendingChildListIndent === null) {
        pendingChildListIndent = indent;
      } else if (indent !== pendingChildListIndent) {
        throw new ValidationError(
          `Line ${lineNumber}: inconsistent indentation under '${currentSectionKey}.${pendingChildListKey}' (expected ${pendingChildListIndent} spaces)`,
        );
      }
      if (!content.startsWith('- ') && content !== '-') {
        throw new ValidationError(
          `Line ${lineNumber}: expected '- item' list entry under '${currentSectionKey}.${pendingChildListKey}'`,
        );
      }
      const itemRaw = content === '-' ? '' : content.slice(2).trim();
      if (!itemRaw) {
        throw new ValidationError(
          `Line ${lineNumber}: empty list item under '${currentSectionKey}.${pendingChildListKey}'`,
        );
      }
      const sectionMap = root[currentSectionKey] as Record<string, unknown>;
      if (!Array.isArray(sectionMap[pendingChildListKey])) {
        sectionMap[pendingChildListKey] = [];
      }
      (sectionMap[pendingChildListKey] as unknown[]).push(parseYamlScalar(itemRaw, lineNumber));
      continue;
    }

    if (
      currentListItemObj !== null &&
      currentSectionMode === 'list' &&
      currentSectionIndent !== null &&
      indent > currentSectionIndent
    ) {
      if (currentListItemChildIndent === null) {
        currentListItemChildIndent = indent;
      } else if (indent !== currentListItemChildIndent) {
        throw new ValidationError(
          `Line ${lineNumber}: inconsistent indentation under '${currentSectionKey}' list item (expected ${currentListItemChildIndent} spaces)`,
        );
      }
      if (content.startsWith('- ') || content === '-') {
        throw new ValidationError(
          `Line ${lineNumber}: expected 'key: value' inside list item under '${currentSectionKey}'`,
        );
      }
      const colonIdx = content.indexOf(':');
      if (colonIdx <= 0) {
        throw new ValidationError(
          `Line ${lineNumber}: expected 'key: value' inside list item under '${currentSectionKey}'`,
        );
      }
      const itemKey = content.slice(0, colonIdx).trim();
      assertSafeKey(itemKey, lineNumber);
      const itemRest = stripInlineYamlComment(content.slice(colonIdx + 1));
      if (itemRest === '') {
        throw new ValidationError(
          `Line ${lineNumber}: empty or nested value for '${itemKey}' inside list item under '${currentSectionKey}' is not supported`,
        );
      }
      if (itemRest.startsWith('[') && itemRest.endsWith(']')) {
        currentListItemObj[itemKey] = parseInlineYamlList(itemRest, lineNumber);
      } else {
        currentListItemObj[itemKey] = parseYamlScalar(itemRest, lineNumber);
      }
      continue;
    }

    pendingChildListKey = null;
    pendingChildListIndent = null;
    currentListItemObj = null;
    currentListItemChildIndent = null;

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
        throw new ValidationError(
          `Line ${lineNumber}: empty list item under '${currentSectionKey}'`,
        );
      }
      if (/^[A-Za-z0-9_-]+\s*:(?:\s|$)/.test(itemRaw)) {
        const colonIdx = itemRaw.indexOf(':');
        const itemKey = itemRaw.slice(0, colonIdx).trim();
        assertSafeKey(itemKey, lineNumber);
        const itemRest = stripInlineYamlComment(itemRaw.slice(colonIdx + 1));
        const itemObj: Record<string, unknown> = Object.create(null) as Record<string, unknown>;
        if (itemRest !== '') {
          if (itemRest.startsWith('[') && itemRest.endsWith(']')) {
            itemObj[itemKey] = parseInlineYamlList(itemRest, lineNumber);
          } else {
            itemObj[itemKey] = parseYamlScalar(itemRest, lineNumber);
          }
        }
        (root[currentSectionKey] as unknown[]).push(itemObj);
        currentListItemObj = itemObj;
        currentListItemChildIndent = null;
      } else {
        (root[currentSectionKey] as unknown[]).push(parseYamlScalar(itemRaw, lineNumber));
      }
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
      pendingChildListKey = childKey;
      pendingChildListIndent = null;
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

export function normalizeInstallList(
  install: string | readonly string[] | undefined,
): string[] {
  if (!install) return [];
  const rawList = typeof install === 'string' ? [install] : install;
  return rawList.map((cmd) => cmd.trim()).filter(Boolean);
}

export function stringifyPipelineYaml(config: PipelineConfig): string {
  const lines: string[] = [
    'version: 1',
    'service:',
    `  name: ${formatYamlScalar(config.service.name)}`,
    `  language: ${config.service.language}`,
  ];

  const installSteps = normalizeInstallList(config.build?.install);
  const allowScripts = config.build?.allowScripts ?? [];
  if (
    config.build?.image ||
    installSteps.length > 0 ||
    allowScripts.length > 0 ||
    config.build?.command
  ) {
    lines.push('', 'build:');
    if (config.build?.image) {
      lines.push(`  image: ${formatYamlScalar(config.build.image)}`);
    }
    if (installSteps.length === 1) {
      lines.push(`  install: ${formatYamlScalar(installSteps[0]!)}`);
    } else if (installSteps.length > 1) {
      lines.push('  install:');
      for (const step of installSteps) {
        lines.push(`    - ${formatYamlScalar(step)}`);
      }
    }
    if (allowScripts.length > 0) {
      lines.push('  allowScripts:');
      for (const pkg of allowScripts) {
        lines.push(`    - ${formatYamlScalar(pkg)}`);
      }
    }
    if (config.build?.command) {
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

  if (config.services && config.services.length > 0) {
    lines.push('', 'services:');
    for (const svc of config.services) {
      lines.push(`  - kind: ${svc.kind}`);
      if (svc.initSql) {
        lines.push(`    initSql: ${formatYamlScalar(svc.initSql)}`);
      }
    }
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

export function detectWorkspaceEcosystems(workspaceDir: string): TargetEcosystem[] {
  const found: TargetEcosystem[] = [];
  const hasAny = (files: readonly string[]) =>
    files.some((file) => existsSync(path.join(workspaceDir, file)));

  if (
    hasAny([
      'package.json',
      'package-lock.json',
      'npm-shrinkwrap.json',
      'pnpm-lock.yaml',
      'yarn.lock',
      'tsconfig.json',
    ])
  ) {
    found.push('node_ts');
  }
  if (
    hasAny([
      'requirements.txt',
      'pyproject.toml',
      'uv.lock',
      'poetry.lock',
      'Pipfile',
      'Pipfile.lock',
    ])
  ) {
    found.push('python');
  }
  if (hasAny(['go.mod', 'go.sum'])) {
    found.push('go');
  }
  if (hasAny(['pom.xml', 'gradle.lockfile', 'build.gradle', 'build.gradle.kts'])) {
    found.push('java');
  }
  if (hasAny(['Cargo.toml', 'Cargo.lock'])) {
    found.push('rust');
  }
  if (hasAny(['composer.json', 'composer.lock'])) {
    found.push('php');
  }
  return found;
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
    { ecosystem: 'npm', file: 'npm-shrinkwrap.json' },
    { ecosystem: 'npm', file: 'pnpm-lock.yaml' },
    { ecosystem: 'npm', file: 'yarn.lock' },
    { ecosystem: 'pypi', file: 'uv.lock' },
    { ecosystem: 'pypi', file: 'poetry.lock' },
    { ecosystem: 'pypi', file: 'Pipfile.lock' },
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

function inferEcosystemsFromCommands(config: PipelineConfig): TargetEcosystem[] {
  const combined = [
    ...normalizeInstallList(config.build?.install),
    config.build?.command ?? '',
    config.build?.image ?? '',
    config.run.command,
    config.test.command,
  ]
    .join(' ')
    .toLowerCase();

  const inferred = new Set<TargetEcosystem>();
  if (/\b(npm|npx|node|tsx|ts-node|vitest|jest|yarn|pnpm)\b/.test(combined)) {
    inferred.add('node_ts');
  }
  if (/\b(python|python3|pip|pip3|pytest|uvicorn|gunicorn|flask|django|poetry)\b/.test(combined)) {
    inferred.add('python');
  }
  if (/\b(go\s+(run|build|test|mod)|golang)\b/.test(combined)) {
    inferred.add('go');
  }
  if (/\b(mvn|mvnw|gradle|gradlew|java|temurin|openjdk)\b/.test(combined)) {
    inferred.add('java');
  }
  if (/\b(cargo|rustc|rust)\b/.test(combined)) {
    inferred.add('rust');
  }
  if (/\b(composer|php|phpunit|artisan)\b/.test(combined)) {
    inferred.add('php');
  }
  return [...inferred];
}

export function resolveRuntimeAndEcosystems(
  config: PipelineConfig,
  workspaceDir?: string,
  existingManifest?: TargetManifest,
): { runtimeLanguage: TargetLanguage; ecosystems: TargetEcosystem[] } {
  const declared = config.service.language;
  const workspaceEcosystems = workspaceDir ? detectWorkspaceEcosystems(workspaceDir) : [];
  const commandEcosystems = inferEcosystemsFromCommands(config);
  const existingEcosystems = existingManifest?.sandboxBuild?.ecosystems ?? [];

  const mergedSet = new Set<TargetEcosystem>([
    ...workspaceEcosystems,
    ...commandEcosystems,
    ...(workspaceDir ? [] : existingEcosystems),
  ]);

  if (
    declared !== 'auto' &&
    declared !== 'polyglot' &&
    declared !== 'other'
  ) {
    mergedSet.add(declared);
  }

  const ecosystems: TargetEcosystem[] =
    mergedSet.size > 0
      ? [...mergedSet]
      : existingManifest
        ? [existingManifest.runtime.language]
        : ['other'];

  if (declared === 'node_ts') {
    return { runtimeLanguage: 'node_ts', ecosystems };
  }
  if (declared === 'python') {
    return { runtimeLanguage: 'python', ecosystems };
  }
  if (
    declared === 'go' ||
    declared === 'java' ||
    declared === 'rust' ||
    declared === 'php' ||
    declared === 'other'
  ) {
    return { runtimeLanguage: 'other', ecosystems };
  }

  // `auto` or `polyglot`: determine primary executable runtime from run/test command first, then repo manifests.
  const runAndTest = `${config.run.command} ${config.test.command}`.toLowerCase();
  if (
    ecosystems.includes('python') &&
    /\b(python|python3|pytest|uvicorn|gunicorn|flask|django|poetry)\b/.test(runAndTest)
  ) {
    return { runtimeLanguage: 'python', ecosystems };
  }
  if (
    ecosystems.includes('node_ts') &&
    /\b(npm|npx|node|tsx|ts-node|vitest|jest|yarn|pnpm)\b/.test(runAndTest)
  ) {
    return { runtimeLanguage: 'node_ts', ecosystems };
  }
  if (ecosystems.includes('node_ts')) {
    return { runtimeLanguage: 'node_ts', ecosystems };
  }
  if (ecosystems.includes('python')) {
    return { runtimeLanguage: 'python', ecosystems };
  }
  return { runtimeLanguage: 'other', ecosystems };
}

export function resolveTargetEcosystems(manifest: TargetManifest): TargetEcosystem[] {
  if (manifest.sandboxBuild?.ecosystems && manifest.sandboxBuild.ecosystems.length > 0) {
    return [...manifest.sandboxBuild.ecosystems];
  }
  return [manifest.runtime.language];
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
  const { runtimeLanguage, ecosystems } = resolveRuntimeAndEcosystems(
    config,
    options.workspaceDir,
    options.existingManifest,
  );

  const { healthUrl, healthPath, effectivePort } = resolveHealthConfig(
    runtimeLanguage,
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

  const installCommands = normalizeInstallList(config.build?.install);
  const allowScripts = config.build?.allowScripts ?? [];
  const baseImage = config.build?.image;
  const services = config.services ?? [];

  const normalizedConfig: PipelineConfig = {
    ...config,
    service: {
      name: displayName,
      language: config.service.language,
    },
    ...(upstreamUrl ? { gateway: { upstreamUrl } } : { gateway: undefined }),
    skills: defaultSkillPacks,
  };

  const hasSandboxBuildFields =
    Boolean(baseImage) ||
    installCommands.length > 0 ||
    allowScripts.length > 0 ||
    Boolean(config.build?.command) ||
    ecosystems.length > 0;

  const manifest = targetManifestSchema.parse({
    targetId: options.targetId,
    displayName,
    repoRef: options.repoUrl,
    ...(options.githubRepo ? { githubRepo: options.githubRepo } : {}),
    baseBranch: options.baseBranch,
    runtime: {
      language: runtimeLanguage,
      startCommand: config.run.command,
      ...(healthUrl ? { healthUrl } : {}),
      testCommand: config.test.command,
      envFile: options.existingManifest?.runtime.envFile ?? '.env.sandbox',
    },
    ...(hasSandboxBuildFields
      ? {
          sandboxBuild: {
            ...(baseImage ? { baseImage } : {}),
            ...(installCommands.length > 0
              ? {
                  installCommands,
                  installCommand: installCommands[0],
                }
              : {}),
            ...(allowScripts.length > 0 ? { allowScripts } : {}),
            ...(config.build?.command ? { buildCommand: config.build.command } : {}),
            ...(ecosystems.length > 0 ? { ecosystems } : {}),
          },
        }
      : {}),
    ...(services.length > 0 ? { services } : {}),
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
    ...(options.existingManifest?.sourceRoots
      ? { sourceRoots: options.existingManifest.sourceRoots }
      : {}),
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

  const ecosystems = resolveTargetEcosystems(manifest);
  const serializedLanguage: PipelineDeclaredLanguage =
    ecosystems.length > 1
      ? 'polyglot'
      : ecosystems.length === 1 && ecosystems[0] !== 'other'
        ? ecosystems[0]!
        : 'auto';

  const explicitInstalls =
    manifest.sandboxBuild?.installCommands && manifest.sandboxBuild.installCommands.length > 0
      ? manifest.sandboxBuild.installCommands
      : manifest.sandboxBuild?.installCommand
        ? [manifest.sandboxBuild.installCommand]
        : [];

  const installField =
    explicitInstalls.length > 1
      ? explicitInstalls
      : explicitInstalls.length === 1
        ? explicitInstalls[0]
        : undefined;

  const allowScripts = manifest.sandboxBuild?.allowScripts ?? [];

  return stringifyPipelineYaml({
    version: 1,
    service: {
      name: manifest.displayName,
      language: serializedLanguage,
    },
    ...(manifest.sandboxBuild?.baseImage ||
    installField ||
    allowScripts.length > 0 ||
    manifest.sandboxBuild?.buildCommand
      ? {
          build: {
            ...(manifest.sandboxBuild?.baseImage
              ? { image: manifest.sandboxBuild.baseImage }
              : {}),
            ...(installField ? { install: installField } : {}),
            ...(allowScripts.length > 0 ? { allowScripts } : {}),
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
    ...(manifest.services && manifest.services.length > 0
      ? { services: manifest.services }
      : {}),
    skills: [...manifest.defaultSkillPacks],
  });
}

/**
 * Inspects standard repository files across ecosystems (`package.json`, `pyproject.toml`,
 * `requirements.txt`, `go.mod`, `Cargo.toml`, `pom.xml`, `Dockerfile`) to synthesize a
 * polyglot-aware starter CI/CD YAML when onboarding a repository without explicit YAML.
 */
export function inspectWorkspaceStarterYaml(workspaceDir: string, displayName: string): string {
  const pkgJsonPath = path.join(workspaceDir, 'package.json');
  const dockerfilePath = path.join(workspaceDir, 'Dockerfile');
  const ecosystems = detectWorkspaceEcosystems(workspaceDir);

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

  const installSteps: string[] = [];
  let buildCmd: string | undefined;
  let startCmd: string | undefined;
  let testCmd: string | undefined;
  let defaultPort: number | undefined;
  let baseImage: string | undefined;

  if (ecosystems.includes('node_ts')) {
    const hasLock = existsSync(path.join(workspaceDir, 'package-lock.json'));
    installSteps.push(hasLock ? 'npm ci' : 'npm install');
    startCmd = 'npm run start';
    testCmd = 'npm test';
    defaultPort = 3000;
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
  }

  if (ecosystems.includes('python')) {
    installSteps.push(
      existsSync(path.join(workspaceDir, 'requirements.txt'))
        ? 'pip install -r requirements.txt'
        : 'pip install .',
    );
    if (!startCmd) {
      const port = exposedPort ?? 8000;
      startCmd = `uvicorn app.main:app --host 0.0.0.0 --port ${port}`;
      defaultPort = port;
    }
    if (!testCmd) {
      testCmd = 'pytest';
    }
  }

  if (ecosystems.includes('go') && !startCmd) {
    baseImage = 'golang:1.23-bookworm';
    installSteps.push('go mod download');
    buildCmd = 'go build -o /tmp/service ./...';
    startCmd = '/tmp/service';
    testCmd = 'go test ./...';
    defaultPort = 8080;
  } else if (ecosystems.includes('rust') && !startCmd) {
    baseImage = 'rust:1.83-slim';
    installSteps.push('cargo fetch');
    startCmd = 'cargo run --offline';
    testCmd = 'cargo test --offline';
    defaultPort = 8080;
  } else if (ecosystems.includes('java') && !startCmd) {
    baseImage = 'maven:3.9-eclipse-temurin-21';
    installSteps.push('mvn dependency:go-offline');
    startCmd = 'mvn spring-boot:run -o';
    testCmd = 'mvn test -o';
    defaultPort = 8080;
  }

  const installField =
    installSteps.length > 1
      ? installSteps
      : installSteps.length === 1
        ? installSteps[0]
        : undefined;

  return stringifyPipelineYaml({
    version: 1,
    service: {
      name: displayName,
      language: ecosystems.length > 1 ? 'polyglot' : 'auto',
    },
    ...(baseImage || installField || buildCmd
      ? {
          build: {
            ...(baseImage ? { image: baseImage } : {}),
            ...(installField ? { install: installField } : {}),
            ...(buildCmd ? { command: buildCmd } : {}),
          },
        }
      : {}),
    run: {
      command: startCmd ?? 'echo "configure run.command"',
      ...(exposedPort ?? defaultPort ? { port: exposedPort ?? defaultPort } : {}),
      ...(startCmd ? { healthcheck: '/healthz' } : {}),
    },
    test: { command: testCmd ?? 'echo "configure test.command"' },
    skills: ['owasp-deep', 'fintech-superapp-tt77', 'anti-scam-patterns'],
  });
}
