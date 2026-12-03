import { z } from 'zod';

export const SAFE_DOCKER_IMAGE_RE =
  /^[a-z0-9][a-z0-9._/-]{0,160}(?::[A-Za-z0-9._-]{1,80})?$/;

export const SHELL_METACHAR_REGEX = /[;&|`$<>\\\r\n\0]/;

export const BLOCKED_ENV_KEY_PATTERN =
  /^(NODE_OPTIONS|LD_PRELOAD|LD_LIBRARY_PATH|DYLD_.*|BASH_ENV|ENV|PYTHONSTARTUP|PYTHONPATH|NODE_PATH|PATH|HOME|IFS|GIT_.*)$/i;

export const NPM_PACKAGE_NAME_RE =
  /^(?:@[a-z0-9][a-z0-9-._~]*\/)?[a-z0-9][a-z0-9-._~]*$/;

export const SIDECAR_KINDS = ['postgres', 'redis', 'mysql'] as const;

export function validateInstallCommand(
  rawCommand: string,
): { ok: true; sanitized: string } | { ok: false; reason: string } {
  const raw = rawCommand.trim();
  if (!raw) {
    return { ok: false, reason: 'build.install command must not be empty' };
  }
  if (SHELL_METACHAR_REGEX.test(raw)) {
    return {
      ok: false,
      reason: 'build.install must be a package-manager command without shell metacharacters',
    };
  }

  const tokens = raw.split(/\s+/).filter(Boolean);
  const bin = tokens[0];

  if (bin === 'npm') {
    const sub = tokens[1];
    if (sub !== 'ci' && sub !== 'install') {
      return { ok: false, reason: "npm install step must be 'npm ci' or 'npm install'" };
    }
    const extraTokens = tokens.slice(2);
    if (
      extraTokens.some((tok) => /^--(no-ignore-scripts|ignore-scripts=false|ignore-scripts=0)$/i.test(tok))
    ) {
      return { ok: false, reason: 'npm install step cannot disable --ignore-scripts' };
    }
    const flags = new Set(extraTokens);
    flags.add('--ignore-scripts');
    flags.add('--no-audit');
    flags.add('--no-fund');
    return { ok: true, sanitized: ['npm', sub, ...flags].join(' ') };
  }

  if (bin === 'pip' || bin === 'pip3') {
    if (tokens[1] !== 'install') {
      return { ok: false, reason: "pip install step must start with 'pip install'" };
    }
    return {
      ok: true,
      sanitized: [
        'python3',
        '-m',
        'pip',
        'install',
        '--no-cache-dir',
        '--no-compile',
        '--target',
        '/opt/antflow-deps/site-packages',
        ...tokens.slice(2),
      ].join(' '),
    };
  }

  if (bin === 'go') {
    if (tokens[1] !== 'mod' || tokens[2] !== 'download') {
      return { ok: false, reason: "Go install step must be 'go mod download'" };
    }
    return { ok: true, sanitized: ['go', 'mod', 'download', ...tokens.slice(3)].join(' ') };
  }

  if (bin === 'cargo') {
    if (tokens[1] !== 'fetch') {
      return { ok: false, reason: "Rust install step must be 'cargo fetch'" };
    }
    return { ok: true, sanitized: ['cargo', 'fetch', ...tokens.slice(2)].join(' ') };
  }

  if (bin === 'mvn') {
    if (tokens[1] !== 'dependency:go-offline') {
      return { ok: false, reason: "Maven install step must start with 'mvn dependency:go-offline'" };
    }
    const flags = new Set(tokens.slice(2));
    flags.add('-B');
    return { ok: true, sanitized: ['mvn', 'dependency:go-offline', ...flags].join(' ') };
  }

  if (bin === 'composer') {
    if (tokens[1] !== 'install') {
      return { ok: false, reason: "Composer install step must start with 'composer install'" };
    }
    const flags = new Set(tokens.slice(2));
    flags.add('--no-scripts');
    flags.add('--no-interaction');
    flags.add('--no-ansi');
    return { ok: true, sanitized: ['composer', 'install', ...flags].join(' ') };
  }

  return {
    ok: false,
    reason: `Unsupported package manager '${bin ?? ''}' in build.install (allowed: npm, pip/pip3, go, cargo, mvn, composer)`,
  };
}

function isSafeRepoRelativePosixPath(raw: string): boolean {
  if (
    !raw ||
    raw === '.' ||
    raw.startsWith('/') ||
    /^[A-Za-z]:/.test(raw) ||
    raw.includes('\\') ||
    raw.includes('\0')
  ) {
    return false;
  }
  if (SHELL_METACHAR_REGEX.test(raw)) {
    return false;
  }
  const segments = raw.split('/');
  return !segments.some((seg) => seg === '' || seg === '..');
}

function isValidHealthcheck(raw: string): boolean {
  if (!raw || /\s/.test(raw) || raw.includes('\\') || /[\u0000-\u001f\u007f]/.test(raw)) {
    return false;
  }
  if (raw.startsWith('/')) {
    if (raw.startsWith('//')) {
      return false;
    }
    const pathPart = raw.split(/[?#]/)[0] ?? '';
    if (pathPart.split('/').includes('..')) {
      return false;
    }
    try {
      const url = new URL(`http://127.0.0.1${raw}`);
      return url.hostname === '127.0.0.1';
    } catch {
      return false;
    }
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1') {
    return false;
  }
  if (parsed.username !== '' || parsed.password !== '') {
    return false;
  }
  const authority = raw.slice('http://'.length).split(/[/?#]/)[0] ?? '';
  if (authority.includes('@')) {
    return false;
  }
  if (parsed.port !== '') {
    const portNum = Number.parseInt(parsed.port, 10);
    if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
      return false;
    }
  }
  if (parsed.pathname.split('/').includes('..')) {
    return false;
  }
  return true;
}

export const npmPackageNameSchema = z
  .string()
  .trim()
  .min(1, 'npm package name must not be empty')
  .max(214, 'npm package name exceeds 214 characters')
  .refine(
    (name) => NPM_PACKAGE_NAME_RE.test(name) && !name.includes('..'),
    'Invalid npm package name',
  );

export const sidecarKindSchema = z.enum(SIDECAR_KINDS);
export type SidecarKind = z.infer<typeof sidecarKindSchema>;

export const sidecarServiceSpecSchema = z
  .object({
    kind: sidecarKindSchema,
    initSql: z
      .string()
      .trim()
      .min(1)
      .max(300)
      .refine(
        isSafeRepoRelativePosixPath,
        "initSql must be a repo-relative POSIX path without '..', leading '/', '\\', or shell metacharacters",
      )
      .optional(),
  })
  .strict()
  .superRefine((service, ctx) => {
    if (service.kind === 'redis' && service.initSql !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['initSql'],
        message: "redis sidecar does not support 'initSql'",
      });
    }
  });
export type SidecarServiceSpec = z.infer<typeof sidecarServiceSpecSchema>;

export const environmentEnvVarSchema = z
  .object({
    name: z
      .string()
      .trim()
      .regex(/^[A-Za-z_][A-Za-z0-9_]*$/, 'Invalid environment variable name')
      .max(120)
      .refine(
        (name) => !BLOCKED_ENV_KEY_PATTERN.test(name),
        'Environment variable name is blocked by sandbox runtime hardening',
      ),
    value: z
      .string()
      .max(500)
      .refine(
        (val) => !/[\r\n\0]/.test(val),
        'Environment variable value must not contain CR, LF, or NUL',
      )
      .optional(),
    from: z.literal('sidecar').optional(),
  })
  .strict()
  .superRefine((entry, ctx) => {
    if (entry.value !== undefined && entry.from !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['from'],
        message: "Env var entry cannot specify both 'value' and 'from'",
      });
    }
  });
export type EnvironmentEnvVar = z.infer<typeof environmentEnvVarSchema>;

export const environmentPlanSchema = z
  .object({
    baseImage: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .refine(
        (img) => SAFE_DOCKER_IMAGE_RE.test(img) && !img.includes('..'),
        'baseImage must be a valid Docker image reference',
      ),
    install: z
      .array(
        z
          .string()
          .trim()
          .min(1)
          .max(300)
          .refine(
            (cmd) => validateInstallCommand(cmd).ok,
            'Install step must use an allowed package manager without shell metacharacters',
          ),
      )
      .max(10),
    run: z
      .object({
        command: z
          .string()
          .trim()
          .min(1)
          .max(300)
          .refine(
            (cmd) => !SHELL_METACHAR_REGEX.test(cmd),
            'run.command must not contain shell metacharacters',
          ),
        port: z.number().int().min(1).max(65535),
        healthcheck: z
          .string()
          .trim()
          .min(1)
          .max(300)
          .refine(
            isValidHealthcheck,
            "run.healthcheck must start with '/' or be a loopback 'http://127.0.0.1:<port>/...' URL",
          ),
      })
      .strict(),
    env: z.array(environmentEnvVarSchema).max(60),
    services: z
      .array(sidecarServiceSpecSchema)
      .max(5)
      .refine(
        (svcs) => new Set(svcs.map((s) => s.kind)).size === svcs.length,
        'Duplicate sidecar service kind',
      ),
    allowScripts: z.array(npmPackageNameSchema).max(20),
  })
  .strict()
  .superRefine((plan, ctx) => {
    // Only the default names survive into pipeline.yaml (`services:` holds kinds, not env names),
    // so a campaign boot injects exactly what the trial injected.
    const allowed = new Set<string>(Object.values(SIDECAR_DEFAULT_ENV_NAMES));
    plan.env.forEach((entry, index) => {
      if (entry.from === 'sidecar' && !allowed.has(entry.name)) {
        ctx.addIssue({
          code: 'custom',
          path: ['env', index, 'name'],
          message: `A sidecar URL is injected only as ${[...allowed].join(', ')}`,
        });
      }
    });
  });
export type EnvironmentPlan = z.infer<typeof environmentPlanSchema>;

export const environmentSetupStatusSchema = z.enum(['running', 'ready', 'failed', 'applied']);
export type EnvironmentSetupStatus = z.infer<typeof environmentSetupStatusSchema>;

export const environmentTryStageSchema = z.enum(['validate', 'build', 'boot', 'health']);
export type EnvironmentTryStage = z.infer<typeof environmentTryStageSchema>;

export const environmentProposalStateSchema = z.object({
  status: environmentSetupStatusSchema,
  startedAt: z.string(),
  finishedAt: z.string().nullable().default(null),
  triesUsed: z.number().int().min(0).max(3).default(0),
  plan: environmentPlanSchema.nullable().default(null),
  proposedPipelineYaml: z.string().nullable().default(null),
  missingEnvKeys: z.array(z.string()).default([]),
  lastStage: environmentTryStageSchema.nullable().default(null),
  lastLog: z.string().nullable().default(null),
  appliedAt: z.string().nullable().default(null),
  /**
   * false: the plan never passed its healthcheck because it needs install scripts nobody approved
   * yet. Saving approves `allowScripts`; a re-run then verifies the plan with them.
   */
  verified: z.boolean().default(true),
});
export type EnvironmentProposalState = z.infer<typeof environmentProposalStateSchema>;

export function extractMissingEnvKeys(
  plan: EnvironmentPlan,
  existingEnvKeys: readonly string[] = [],
): string[] {
  const existing = new Set(existingEnvKeys);
  const missing = new Set<string>();
  for (const entry of plan.env) {
    if (entry.value === undefined && entry.from === undefined && !existing.has(entry.name)) {
      missing.add(entry.name);
    }
  }
  return [...missing].sort();
}

export function extractLiteralEnvText(
  plan: EnvironmentPlan,
  existingEnvKeys: readonly string[] = [],
): string {
  const existing = new Set(existingEnvKeys);
  const literals = new Map<string, string>();
  for (const entry of plan.env) {
    if (entry.value !== undefined && !existing.has(entry.name)) {
      literals.set(entry.name, entry.value);
    }
  }
  return [...literals.entries()].map(([name, value]) => `${name}=${value}`).join('\n');
}

function formatYamlScalar(value: string): string {
  if (
    value === '' ||
    /[:#[\]{}&*!|>'"%@`?]/.test(value) ||
    /^\s|\s$/.test(value) ||
    /^-\s/.test(value) ||
    /^(true|false|null|~|-?\d+)$/i.test(value)
  ) {
    return JSON.stringify(value);
  }
  return value;
}

export function compileEnvironmentPlanToPipelineYaml(
  plan: EnvironmentPlan,
  meta: {
    serviceName: string;
    language?: string;
    testCommand?: string;
    buildCommand?: string;
    gatewayUpstreamUrl?: string;
    skills?: readonly string[];
  },
): string {
  const serviceName = meta.serviceName.trim() || 'service';
  const language = meta.language?.trim() || 'auto';
  const testCommand = meta.testCommand?.trim() || 'echo "configure test.command"';

  const lines: string[] = [
    'version: 1',
    'service:',
    `  name: ${formatYamlScalar(serviceName)}`,
    `  language: ${formatYamlScalar(language)}`,
    '',
    'build:',
    `  image: ${formatYamlScalar(plan.baseImage)}`,
  ];

  if (plan.install.length === 1) {
    lines.push(`  install: ${formatYamlScalar(plan.install[0]!)}`);
  } else if (plan.install.length > 1) {
    lines.push('  install:');
    for (const step of plan.install) {
      lines.push(`    - ${formatYamlScalar(step)}`);
    }
  }

  if (plan.allowScripts.length > 0) {
    lines.push('  allowScripts:');
    for (const pkg of plan.allowScripts) {
      lines.push(`    - ${formatYamlScalar(pkg)}`);
    }
  }

  if (meta.buildCommand?.trim()) {
    lines.push(`  command: ${formatYamlScalar(meta.buildCommand.trim())}`);
  }

  lines.push(
    '',
    'run:',
    `  command: ${formatYamlScalar(plan.run.command)}`,
    `  port: ${plan.run.port}`,
    `  healthcheck: ${formatYamlScalar(plan.run.healthcheck)}`,
    '',
    'test:',
    `  command: ${formatYamlScalar(testCommand)}`,
  );

  if (meta.gatewayUpstreamUrl?.trim()) {
    lines.push(
      '',
      'gateway:',
      `  upstreamUrl: ${formatYamlScalar(meta.gatewayUpstreamUrl.trim())}`,
    );
  }

  if (plan.services.length > 0) {
    lines.push('', 'services:');
    for (const svc of plan.services) {
      lines.push(`  - kind: ${svc.kind}`);
      if (svc.initSql) {
        lines.push(`    initSql: ${formatYamlScalar(svc.initSql)}`);
      }
    }
  }

  const skills =
    meta.skills && meta.skills.length > 0
      ? meta.skills.map((s) => s.trim()).filter(Boolean)
      : ['owasp-deep', 'fintech-superapp-tt77', 'anti-scam-patterns'];

  lines.push('', 'skills:');
  for (const skill of skills) {
    lines.push(`  - ${formatYamlScalar(skill)}`);
  }

  return `${lines.join('\n')}\n`;
}

const SIDECAR_DEFAULT_ENV_NAMES: Record<SidecarKind, string> = {
  postgres: 'DATABASE_URL',
  redis: 'REDIS_URL',
  mysql: 'MYSQL_URL',
};

function inferPortFromHealthcheck(healthcheck: string | undefined): number | undefined {
  if (!healthcheck || healthcheck.startsWith('/')) {
    return undefined;
  }
  try {
    const parsed = new URL(healthcheck);
    if (parsed.port) {
      const port = Number.parseInt(parsed.port, 10);
      if (Number.isInteger(port) && port >= 1 && port <= 65535) {
        return port;
      }
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function parseEnvironmentPlanFromPipeline(
  config: {
    build?: { image?: string; install?: string | string[]; allowScripts?: string[] };
    run: { command: string; port?: number; healthcheck?: string };
    services?: SidecarServiceSpec[];
  },
  options?: { defaultBaseImage?: string },
): EnvironmentPlan {
  const baseImage =
    config.build?.image?.trim() || options?.defaultBaseImage?.trim() || 'antflow-sandbox:latest';

  const rawInstall = config.build?.install;
  const install = (typeof rawInstall === 'string' ? [rawInstall] : (rawInstall ?? []))
    .map((cmd) => cmd.trim())
    .filter(Boolean);

  const healthcheck = config.run.healthcheck?.trim() || '/healthz';
  const port = config.run.port ?? inferPortFromHealthcheck(healthcheck) ?? 3000;
  const services = config.services ?? [];
  const env: EnvironmentEnvVar[] = services.map((svc) => ({
    name: SIDECAR_DEFAULT_ENV_NAMES[svc.kind],
    from: 'sidecar',
  }));
  const allowScripts = config.build?.allowScripts ?? [];

  return environmentPlanSchema.parse({
    baseImage,
    install,
    run: {
      command: config.run.command,
      port,
      healthcheck,
    },
    env,
    services,
    allowScripts,
  });
}
