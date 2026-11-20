import type { OAuthBackendConfig } from './core/config';
import { createAuthGuard } from './core/http';
import {
  CryptoTokenGenerator,
  ScryptPasswordHasher,
  SystemClock,
  type Clock,
  type PasswordHasher,
  type TokenGenerator,
} from './core/security';
import { createDatabaseClient, type DatabaseClient } from './db/client';
import { createAuthRepository, type AuthRepository } from './modules/auth/auth.repository';
import { createAuthService, type AuthService } from './modules/auth/auth.service';
import { GitHubProvider } from './modules/auth/providers/github.provider';
import { OidcProvider } from './modules/auth/providers/oidc.provider';
import {
  createOAuthProviderRegistry,
  type OAuthProviderRegistry,
} from './modules/auth/providers/registry';
import { createWorkerService, type WorkerService } from './modules/workers/workers.service';
import {
  createAssignmentRepository,
  type AssignmentRepository,
} from './repositories/assignmentRepository';
import { createAuditRepository, type AuditRepository } from './repositories/auditRepository';
import {
  createCapabilityGrantRepository,
  type CapabilityGrantRepository,
} from './repositories/capabilityGrantRepository';
import { createCanvasRepository, type CanvasRepository } from './repositories/canvasRepository';
import {
  createOrganizationRepository,
  type OrganizationRepository,
} from './repositories/organizationRepository';
import { createWorkerRepository, type WorkerRepository } from './repositories/workerRepository';

export interface ContainerOptions {
  dbPath?: string;
  clock?: Clock;
  sessionTtlMs?: number;
  oauth?: OAuthBackendConfig;
  oauthFetchImpl?: typeof fetch;
}

export interface AppContainer {
  dbClient: DatabaseClient;
  security: {
    passwordHasher: PasswordHasher;
    tokenGenerator: TokenGenerator;
    clock: Clock;
  };
  repositories: {
    organizations: OrganizationRepository;
    workers: WorkerRepository;
    capabilityGrants: CapabilityGrantRepository;
    assignments: AssignmentRepository;
    audits: AuditRepository;
    canvas: CanvasRepository;
    auth: AuthRepository;
  };
  services: {
    auth: AuthService;
    oauthProviders: OAuthProviderRegistry;
    workers: WorkerService;
  };
  guards: ReturnType<typeof createAuthGuard>;
  close: () => void;
}

export function createContainer(options: ContainerOptions = {}): AppContainer {
  const dbPath = options.dbPath ?? ':memory:';
  const dbClient = createDatabaseClient(dbPath);

  const passwordHasher = new ScryptPasswordHasher();
  const tokenGenerator = new CryptoTokenGenerator();
  const clock = options.clock ?? new SystemClock();

  const organizations = createOrganizationRepository(dbClient);
  const workers = createWorkerRepository(dbClient);
  const capabilityGrants = createCapabilityGrantRepository(dbClient);
  const assignments = createAssignmentRepository(dbClient);
  const audits = createAuditRepository(dbClient);
  const canvas = createCanvasRepository(dbClient);
  const authRepo = createAuthRepository(dbClient);

  const oauthProviders = createOAuthProviderRegistry([
    new OidcProvider({
      id: 'google',
      displayName: 'Google',
      issuerUrl: 'https://accounts.google.com',
      clientId: options.oauth?.google?.clientId ?? '',
      clientSecret: options.oauth?.google?.clientSecret ?? '',
      fetchImpl: options.oauthFetchImpl,
      clock,
    }),
    new OidcProvider({
      id: 'fpt_sso',
      displayName: 'FPT SSO',
      issuerUrl: options.oauth?.fptSso?.issuerUrl ?? '',
      clientId: options.oauth?.fptSso?.clientId ?? '',
      clientSecret: options.oauth?.fptSso?.clientSecret ?? '',
      allowedDomains: options.oauth?.fptSso?.allowedDomains,
      defaultOrgPolicy: options.oauth?.fptSso?.defaultOrgId
        ? {
            orgId: options.oauth.fptSso.defaultOrgId,
            orgName: options.oauth.fptSso.defaultOrgName ?? 'FPT Enterprise',
            defaultRoles: ['member'],
          }
        : undefined,
      fetchImpl: options.oauthFetchImpl,
      clock,
    }),
    new GitHubProvider({
      clientId: options.oauth?.github?.clientId ?? '',
      clientSecret: options.oauth?.github?.clientSecret ?? '',
      fetchImpl: options.oauthFetchImpl,
    }),
  ]);

  const authService = createAuthService({
    dbClient,
    authRepo,
    auditRepo: audits,
    passwordHasher,
    tokenGenerator,
    clock,
    sessionTtlMs: options.sessionTtlMs,
    oauthProviders,
    publicBaseUrl: options.oauth?.publicUrl,
    webAppUrl: options.oauth?.webAppUrl,
  });

  const workerService = createWorkerService({
    dbClient,
    workerRepo: workers,
    grantRepo: capabilityGrants,
    orgRepo: organizations,
    auditRepo: audits,
    clock,
  });

  const guards = createAuthGuard(authService);

  return {
    dbClient,
    security: {
      passwordHasher,
      tokenGenerator,
      clock,
    },
    repositories: {
      organizations,
      workers,
      capabilityGrants,
      assignments,
      audits,
      canvas,
      auth: authRepo,
    },
    services: {
      auth: authService,
      oauthProviders,
      workers: workerService,
    },
    guards,
    close: () => {
      dbClient.close();
    },
  };
}
