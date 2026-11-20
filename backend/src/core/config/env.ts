import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const optionalTrimmedString = z
  .string()
  .optional()
  .transform((v) => {
    const trimmed = v?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : undefined;
  });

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
});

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
  oauth: OAuthBackendConfig;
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

  const parsed = backendEnvSchema.parse(process.env);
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
  };
}
