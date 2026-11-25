import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { ValidationError } from '../errors';

const optionalTrimmedString = z
  .string()
  .optional()
  .transform((v) => {
    const trimmed = v?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : undefined;
  });

const emptyToUndefined = (value: unknown) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const MODEL_PROVIDERS = ['bedrock'] as const;

const optionalProvider = z.preprocess(emptyToUndefined, z.enum(MODEL_PROVIDERS).optional());

const optionalBooleanFlag = z.preprocess(
  emptyToUndefined,
  z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
);

const backendEnvSchema = z.object({
  ANTFLOW_HOST: z.string().trim().min(1, 'ANTFLOW_HOST is required'),
  ANTFLOW_PORT: z.coerce
    .number()
    .int()
    .positive('ANTFLOW_PORT must be a positive integer'),
  ANTFLOW_DB_PATH: z.string().trim().min(1, 'ANTFLOW_DB_PATH is required'),
  ANTFLOW_SESSION_TTL_MS: z.coerce
    .number()
    .int()
    .positive('ANTFLOW_SESSION_TTL_MS must be a positive integer'),
  /** Shield Gateway (P3). Always bound to 127.0.0.1; only the port is configurable. */
  ANTFLOW_GATEWAY_PORT: z.coerce.number().int().min(1).max(65535).default(4330),
  /** Enables demo-only routes (canary scenarios). "1" or "true". */
  ANTFLOW_DEMO: z.preprocess(emptyToUndefined, z.enum(['0', '1', 'true', 'false']).optional().transform((v) => v === '1' || v === 'true')),
  /** Flow C: heuristic anomaly clusters over gateway traffic + LLM triage. */
  ANTFLOW_ANOMALY: z.preprocess(emptyToUndefined, z.enum(['0', '1', 'true', 'false']).optional().transform((v) => v === '1' || v === 'true')),
  /** Slack incoming webhook (https://hooks.slack.com/services/...). A secret: never logged. */
  ANTFLOW_SLACK_WEBHOOK_URL: z.preprocess(emptyToUndefined, z.string().url().optional()),
  /** Flow A automatic: poll OSV (api.osv.dev) for every target's locked versions. */
  ANTFLOW_WATCHDOG: z.preprocess(emptyToUndefined, z.enum(['0', '1', 'true', 'false']).optional().transform((v) => v === '1' || v === 'true')),
  ANTFLOW_WATCHDOG_INTERVAL_MS: z.preprocess(emptyToUndefined, z.coerce.number().int().min(60_000).max(24 * 60 * 60_000).default(15 * 60_000)),
  ANTFLOW_PUBLIC_URL: optionalTrimmedString,
  ANTFLOW_WEB_APP_URL: optionalTrimmedString,
  OAUTH_GOOGLE_CLIENT_ID: optionalTrimmedString,
  OAUTH_GOOGLE_CLIENT_SECRET: optionalTrimmedString,
  OAUTH_FPT_ISSUER_URL: optionalTrimmedString,
  OAUTH_FPT_CLIENT_ID: optionalTrimmedString,
  OAUTH_FPT_CLIENT_SECRET: optionalTrimmedString,
  OAUTH_FPT_ALLOWED_DOMAINS: optionalTrimmedString,
  OAUTH_FPT_DEFAULT_ORG_ID: optionalTrimmedString,
  OAUTH_FPT_DEFAULT_ORG_NAME: optionalTrimmedString,
  OAUTH_GITHUB_CLIENT_ID: optionalTrimmedString,
  OAUTH_GITHUB_CLIENT_SECRET: optionalTrimmedString,
  ANTFLOW_FAST_PROVIDER: optionalProvider,
  ANTFLOW_FAST_MODEL: optionalTrimmedString,
  ANTFLOW_STRONG_PROVIDER: optionalProvider,
  ANTFLOW_STRONG_MODEL: optionalTrimmedString,
  ANTFLOW_AWS_REGION: optionalTrimmedString,
  ANTFLOW_AWS_BEARER_TOKEN: optionalTrimmedString,
  ANTFLOW_AWS_ACCESS_KEY_ID: optionalTrimmedString,
  ANTFLOW_AWS_SECRET_ACCESS_KEY: optionalTrimmedString,
  ANTFLOW_AWS_SESSION_TOKEN: optionalTrimmedString,
  ANTFLOW_SANDBOX_IMAGE: optionalTrimmedString,
  ANTFLOW_MAX_CONCURRENT_SANDBOXES: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(2).optional(),
  ),
  ANTFLOW_SANDBOX_ALLOW_LOCAL_FALLBACK: optionalBooleanFlag,
  ANTFLOW_GITHUB_SANDBOX_TOKEN: optionalTrimmedString,
  ANTFLOW_GITHUB_SANDBOX_REPO: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .trim()
      .regex(/^[A-Za-z0-9._-]+\/[A-Za-z0-9._-]+$/, 'must be in owner/repo format')
      .optional(),
  ),
  ANTFLOW_GITHUB_SANDBOX_BASE_BRANCH: optionalTrimmedString,
  ANTFLOW_GITHUB_APP_ID: optionalTrimmedString,
  ANTFLOW_GITHUB_APP_SLUG: optionalTrimmedString,
  ANTFLOW_GITHUB_APP_PRIVATE_KEY: optionalTrimmedString,
  ANTFLOW_GITHUB_APP_PRIVATE_KEY_PATH: optionalTrimmedString,
}).superRefine((value, ctx) => {
  if (Boolean(value.ANTFLOW_AWS_ACCESS_KEY_ID) !== Boolean(value.ANTFLOW_AWS_SECRET_ACCESS_KEY)) {
    ctx.addIssue({
      code: 'custom',
      path: ['ANTFLOW_AWS_ACCESS_KEY_ID'],
      message:
        'ANTFLOW_AWS_ACCESS_KEY_ID and ANTFLOW_AWS_SECRET_ACCESS_KEY must be set together',
    });
  }

  const hasAnyGithubApp = Boolean(
    value.ANTFLOW_GITHUB_APP_ID ||
      value.ANTFLOW_GITHUB_APP_SLUG ||
      value.ANTFLOW_GITHUB_APP_PRIVATE_KEY ||
      value.ANTFLOW_GITHUB_APP_PRIVATE_KEY_PATH,
  );
  if (hasAnyGithubApp) {
    if (!value.ANTFLOW_GITHUB_APP_ID) {
      ctx.addIssue({
        code: 'custom',
        path: ['ANTFLOW_GITHUB_APP_ID'],
        message: 'ANTFLOW_GITHUB_APP_ID is required when GitHub App auth is configured',
      });
    }
    if (!value.ANTFLOW_GITHUB_APP_SLUG) {
      ctx.addIssue({
        code: 'custom',
        path: ['ANTFLOW_GITHUB_APP_SLUG'],
        message: 'ANTFLOW_GITHUB_APP_SLUG is required when GitHub App auth is configured',
      });
    }
    if (!value.ANTFLOW_GITHUB_APP_PRIVATE_KEY && !value.ANTFLOW_GITHUB_APP_PRIVATE_KEY_PATH) {
      ctx.addIssue({
        code: 'custom',
        path: ['ANTFLOW_GITHUB_APP_PRIVATE_KEY_PATH'],
        message:
          'Either ANTFLOW_GITHUB_APP_PRIVATE_KEY or ANTFLOW_GITHUB_APP_PRIVATE_KEY_PATH is required when GitHub App auth is configured',
      });
    }
  }
});

export interface ModelTierConfig {
  provider: (typeof MODEL_PROVIDERS)[number];
  model: string;
}

export interface SecurityEngineConfig {
  models: {
    fast?: ModelTierConfig;
    strong?: ModelTierConfig;
  };
  aws: {
    region?: string;
    bearerToken?: string;
    credentials?: {
      accessKeyId: string;
      secretAccessKey: string;
      sessionToken?: string;
    };
  };
  sandbox: {
    image: string;
    maxConcurrent: number;
    allowLocalFallback: boolean;
  };
  github: {
    token?: string;
    repo?: string;
    baseBranch: string;
    app?: {
      appId: string;
      slug: string;
      privateKey: string;
    };
  };
}

export interface OAuthBackendConfig {
  publicUrl: string;
  webAppUrl?: string;
  google?: {
    clientId: string;
    clientSecret: string;
  };
  fptSso?: {
    issuerUrl: string;
    clientId: string;
    clientSecret: string;
    allowedDomains: string[];
    defaultOrgId?: string;
    defaultOrgName?: string;
  };
  github?: {
    clientId: string;
    clientSecret: string;
  };
}

export interface BackendEnv {
  host: string;
  port: number;
  dbPath: string;
  sessionTtlMs: number;
  gateway: { host: '127.0.0.1'; port: number };
  demoEnabled: boolean;
  anomalyEnabled: boolean;
  watchdog: { enabled: boolean; intervalMs: number };
  slackWebhookUrl?: string;
  oauth: OAuthBackendConfig;
  security: SecurityEngineConfig;
}

function buildTier(provider?: ModelTierConfig['provider'], model?: string): ModelTierConfig | undefined {
  return provider && model ? { provider, model } : undefined;
}

function expandHomePath(rawPath: string): string {
  if (rawPath === '~') {
    return homedir();
  }
  if (rawPath.startsWith('~/')) {
    return join(homedir(), rawPath.slice(2));
  }
  return rawPath;
}

function resolveGitHubAppConfig(
  parsed: z.infer<typeof backendEnvSchema>,
): SecurityEngineConfig['github']['app'] {
  const appId = parsed.ANTFLOW_GITHUB_APP_ID;
  const slug = parsed.ANTFLOW_GITHUB_APP_SLUG;
  if (!appId || !slug) {
    return undefined;
  }

  let privateKey: string;
  if (parsed.ANTFLOW_GITHUB_APP_PRIVATE_KEY) {
    privateKey = parsed.ANTFLOW_GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, '\n');
  } else if (parsed.ANTFLOW_GITHUB_APP_PRIVATE_KEY_PATH) {
    const resolvedPath = expandHomePath(parsed.ANTFLOW_GITHUB_APP_PRIVATE_KEY_PATH);
    if (!existsSync(resolvedPath)) {
      throw new ValidationError(
        `ANTFLOW_GITHUB_APP_PRIVATE_KEY_PATH file does not exist: ${resolvedPath}`,
      );
    }
    privateKey = readFileSync(resolvedPath, 'utf-8');
  } else {
    return undefined;
  }

  if (!privateKey.includes('PRIVATE KEY')) {
    throw new ValidationError(
      'GitHub App private key must be a valid PEM-encoded private key',
    );
  }

  return { appId, slug, privateKey };
}

const PACKAGE_ROOT_ENV = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../.env',
);

export function loadBackendEnv(envFilePath?: string): BackendEnv {
  const candidates = envFilePath
    ? [envFilePath]
    : [resolve(process.cwd(), '.env'), PACKAGE_ROOT_ENV];

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      break;
    }
  }

  return parseBackendEnv(process.env);
}

export function parseBackendEnv(source: NodeJS.ProcessEnv): BackendEnv {
  const parsed = backendEnvSchema.parse(source);
  const publicUrl =
    parsed.ANTFLOW_PUBLIC_URL?.replace(/\/+$/, '') ??
    `http://${parsed.ANTFLOW_HOST}:${parsed.ANTFLOW_PORT}`;

  const allowedDomains = parsed.OAUTH_FPT_ALLOWED_DOMAINS
    ? parsed.OAUTH_FPT_ALLOWED_DOMAINS.split(',')
        .map((d) => d.trim().toLowerCase())
        .filter(Boolean)
    : [];

  return {
    host: parsed.ANTFLOW_HOST,
    port: parsed.ANTFLOW_PORT,
    dbPath: expandHomePath(parsed.ANTFLOW_DB_PATH),
    sessionTtlMs: parsed.ANTFLOW_SESSION_TTL_MS,
    gateway: { host: '127.0.0.1', port: parsed.ANTFLOW_GATEWAY_PORT },
    demoEnabled: parsed.ANTFLOW_DEMO,
    anomalyEnabled: parsed.ANTFLOW_ANOMALY,
    watchdog: { enabled: parsed.ANTFLOW_WATCHDOG, intervalMs: parsed.ANTFLOW_WATCHDOG_INTERVAL_MS },
    slackWebhookUrl: parsed.ANTFLOW_SLACK_WEBHOOK_URL,
    oauth: {
      publicUrl,
      webAppUrl: parsed.ANTFLOW_WEB_APP_URL?.replace(/\/+$/, ''),
      google:
        parsed.OAUTH_GOOGLE_CLIENT_ID && parsed.OAUTH_GOOGLE_CLIENT_SECRET
          ? {
              clientId: parsed.OAUTH_GOOGLE_CLIENT_ID,
              clientSecret: parsed.OAUTH_GOOGLE_CLIENT_SECRET,
            }
          : undefined,
      fptSso:
        parsed.OAUTH_FPT_ISSUER_URL &&
        parsed.OAUTH_FPT_CLIENT_ID &&
        parsed.OAUTH_FPT_CLIENT_SECRET
          ? {
              issuerUrl: parsed.OAUTH_FPT_ISSUER_URL.replace(/\/+$/, ''),
              clientId: parsed.OAUTH_FPT_CLIENT_ID,
              clientSecret: parsed.OAUTH_FPT_CLIENT_SECRET,
              allowedDomains,
              defaultOrgId: parsed.OAUTH_FPT_DEFAULT_ORG_ID,
              defaultOrgName: parsed.OAUTH_FPT_DEFAULT_ORG_NAME,
            }
          : undefined,
      github:
        parsed.OAUTH_GITHUB_CLIENT_ID && parsed.OAUTH_GITHUB_CLIENT_SECRET
          ? {
              clientId: parsed.OAUTH_GITHUB_CLIENT_ID,
              clientSecret: parsed.OAUTH_GITHUB_CLIENT_SECRET,
            }
          : undefined,
    },
    security: {
      models: {
        fast: buildTier(parsed.ANTFLOW_FAST_PROVIDER, parsed.ANTFLOW_FAST_MODEL),
        strong: buildTier(parsed.ANTFLOW_STRONG_PROVIDER, parsed.ANTFLOW_STRONG_MODEL),
      },
      aws: {
        region: parsed.ANTFLOW_AWS_REGION,
        bearerToken: parsed.ANTFLOW_AWS_BEARER_TOKEN,
        credentials:
          parsed.ANTFLOW_AWS_ACCESS_KEY_ID && parsed.ANTFLOW_AWS_SECRET_ACCESS_KEY
            ? {
                accessKeyId: parsed.ANTFLOW_AWS_ACCESS_KEY_ID,
                secretAccessKey: parsed.ANTFLOW_AWS_SECRET_ACCESS_KEY,
                sessionToken: parsed.ANTFLOW_AWS_SESSION_TOKEN,
              }
            : undefined,
      },
      sandbox: {
        image: parsed.ANTFLOW_SANDBOX_IMAGE ?? 'antflow-sandbox:latest',
        maxConcurrent: parsed.ANTFLOW_MAX_CONCURRENT_SANDBOXES ?? 2,
        allowLocalFallback: parsed.ANTFLOW_SANDBOX_ALLOW_LOCAL_FALLBACK,
      },
      github: {
        token: parsed.ANTFLOW_GITHUB_SANDBOX_TOKEN,
        repo: parsed.ANTFLOW_GITHUB_SANDBOX_REPO,
        baseBranch: parsed.ANTFLOW_GITHUB_SANDBOX_BASE_BRANCH ?? 'main',
        app: resolveGitHubAppConfig(parsed),
      },
    },
  };
}
