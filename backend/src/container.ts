import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OAuthBackendConfig, SecurityEngineConfig } from './core/config';
import { createAuthGuard } from './core/http';
import {
  createVaultCrypto,
  CryptoTokenGenerator,
  ScryptPasswordHasher,
  SystemClock,
  type Clock,
  type PasswordHasher,
  type TokenGenerator,
  type VaultCrypto,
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
import {
  createGitHubIntegrationRepository,
  type GitHubIntegrationRepository,
} from './modules/integrations/github/githubIntegration.repository';
import {
  createGitHubIntegrationService,
  type GitHubIntegrationService,
} from './modules/integrations/github/githubIntegration.service';
import { createReachabilityStep } from './modules/security-engine/code-graph/reachabilityStep';
import { createExploitStep } from './modules/security-engine/workforce/exploitStep';
import type { SandboxExecutor } from './modules/security-engine/sandbox/dockerSandbox';
import { createIntakeStep } from './modules/security-engine/intel/intakeStep';
import {
  createIntelService,
  type IntelService,
} from './modules/security-engine/intel/intel.service';
import type { WorkerModelResolver } from './modules/security-engine/llm/modelRegistry';
import {
  createIncidentPipeline,
  type IncidentPipeline,
  type IncidentPipelineStep,
} from './jobs/incidentPipeline';
import { createJobQueue, type JobQueue } from './jobs/jobQueue';
import {
  createSecurityAdvisoriesRepository,
  type SecurityAdvisoriesRepository,
} from './modules/incidents/securityAdvisories.repository';
import {
  createSecurityTargetsRepository,
  type SecurityTargetsRepository,
} from './modules/incidents/securityTargets.repository';
import {
  createIncidentsRepository,
  type IncidentsRepository,
} from './modules/incidents/incidents.repository';
import {
  createIncidentService,
  type IncidentService,
  type NotificationOutboxWriter,
} from './modules/incidents/incidents.service';
import {
  createLlmProviderRepository,
  type LlmProviderRepository,
} from './modules/integrations/llm/llmProvider.repository';
import {
  createLlmProviderService,
  type LlmProviderService,
} from './modules/integrations/llm/llmProvider.service';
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
  github?: SecurityEngineConfig['github'];
  githubFetchImpl?: typeof fetch;
  llmFetchImpl?: typeof fetch;
  vaultMasterKey?: Buffer;
  outboxWriter?: NotificationOutboxWriter;
  fixturesRoot?: string;
  /** Test override; by default workers resolve their model from the admin-curated DB catalog. */
  resolveWorkerModel?: WorkerModelResolver;
  /** Needed for the exploit step; without it the pipeline ends after reachability. */
  sandbox?: SandboxExecutor;
  pipelineSteps?: readonly IncidentPipelineStep[];
}

export interface AppContainer {
  dbClient: DatabaseClient;
  security: {
    passwordHasher: PasswordHasher;
    tokenGenerator: TokenGenerator;
    clock: Clock;
    vaultCrypto: VaultCrypto;
  };
  repositories: {
    organizations: OrganizationRepository;
    workers: WorkerRepository;
    capabilityGrants: CapabilityGrantRepository;
    assignments: AssignmentRepository;
    audits: AuditRepository;
    canvas: CanvasRepository;
    auth: AuthRepository;
    githubIntegration: GitHubIntegrationRepository;
    llmProviders: LlmProviderRepository;
    incidents: IncidentsRepository;
    securityTargets: SecurityTargetsRepository;
    securityAdvisories: SecurityAdvisoriesRepository;
  };
  services: {
    auth: AuthService;
    oauthProviders: OAuthProviderRegistry;
    workers: WorkerService;
    githubIntegration: GitHubIntegrationService;
    llmProvider: LlmProviderService;
    incidents: IncidentService;
    intel: IntelService;
  };
  guards: ReturnType<typeof createAuthGuard>;
  fixturesRoot: string;
  jobs: { queue: JobQueue; incidentPipeline: IncidentPipeline };
  close: () => void;
}

export function createContainer(options: ContainerOptions = {}): AppContainer {
  const dbPath = options.dbPath ?? ':memory:';
  const dbClient = createDatabaseClient(dbPath);

  const passwordHasher = new ScryptPasswordHasher();
  const tokenGenerator = new CryptoTokenGenerator();
  const clock = options.clock ?? new SystemClock();
  const vaultCrypto = createVaultCrypto({
    masterKey: options.vaultMasterKey,
    inMemory: dbPath === ':memory:',
  });

  const organizations = createOrganizationRepository(dbClient);
  const workers = createWorkerRepository(dbClient);
  const capabilityGrants = createCapabilityGrantRepository(dbClient);
  const assignments = createAssignmentRepository(dbClient);
  const audits = createAuditRepository(dbClient);
  const canvas = createCanvasRepository(dbClient);
  const authRepo = createAuthRepository(dbClient);
  const githubIntegrationRepo = createGitHubIntegrationRepository(dbClient);
  const llmProvidersRepo = createLlmProviderRepository(dbClient);
  const incidentsRepo = createIncidentsRepository(dbClient);
  const securityTargetsRepo = createSecurityTargetsRepository(dbClient);
  const securityAdvisoriesRepo = createSecurityAdvisoriesRepository(dbClient);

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

  const githubIntegrationService = createGitHubIntegrationService({
    repo: githubIntegrationRepo,
    auditRepo: audits,
    tokenGenerator,
    clock,
    githubConfig: options.github,
    webAppUrl: options.oauth?.webAppUrl,
    fetchImpl: options.githubFetchImpl ?? options.oauthFetchImpl,
  });

  const llmProviderService = createLlmProviderService({
    dbClient,
    repo: llmProvidersRepo,
    auditRepo: audits,
    vaultCrypto,
    tokenGenerator,
    clock,
    fetchImpl: options.llmFetchImpl ?? options.oauthFetchImpl,
  });

  const workerService = createWorkerService({
    dbClient,
    workerRepo: workers,
    grantRepo: capabilityGrants,
    orgRepo: organizations,
    auditRepo: audits,
    clock,
    llmProviderService,
  });

  const incidentService = createIncidentService({
    dbClient,
    incidentsRepo,
    assignmentRepo: assignments,
    workerRepo: workers,
    orgRepo: organizations,
    auditRepo: audits,
    clock,
    outboxWriter: options.outboxWriter,
  });

  const fixturesRoot =
    options.fixturesRoot ??
    join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'targets');
  const worktreesRoot = join(dirname(fixturesRoot), '.antflow-worktrees');
  const resolveWorkerModel: WorkerModelResolver =
    options.resolveWorkerModel ??
    ((orgId, ref) => llmProviderService.resolveWorkerModel(orgId, ref));
  const jobQueue = createJobQueue({ concurrency: 2 });
  const incidentPipeline = createIncidentPipeline({
    incidents: incidentService,
    queue: jobQueue,
    steps: options.pipelineSteps ?? [
      createIntakeStep({
        advisories: securityAdvisoriesRepo,
        workers: workerService,
        capabilityGrantRepository: capabilityGrants,
        auditRepository: audits,
        clock,
        fixturesRoot,
        worktreesRoot,
        resolveWorkerModel,
      }),
      createReachabilityStep({ fixturesRoot }),
      ...(options.sandbox
        ? [
            createExploitStep({
              workers: workerService,
              targets: securityTargetsRepo,
              capabilityGrantRepository: capabilityGrants,
              auditRepository: audits,
              clock,
              sandbox: options.sandbox,
              fixturesRoot,
              worktreesRoot,
              collectOrgSecrets: (orgId) => llmProviderService.collectOrgSecrets(orgId),
              resolveWorkerModel,
            }),
          ]
        : []),
    ],
  });
  const intelService = createIntelService({
    advisories: securityAdvisoriesRepo,
    targets: securityTargetsRepo,
    incidents: incidentService,
    pipeline: incidentPipeline,
    clock,
    fixturesRoot,
    workers: workerService,
    worktreesRoot,
  });

  const guards = createAuthGuard(authService);

  return {
    dbClient,
    security: {
      passwordHasher,
      tokenGenerator,
      clock,
      vaultCrypto,
    },
    repositories: {
      organizations,
      workers,
      capabilityGrants,
      assignments,
      audits,
      canvas,
      auth: authRepo,
      githubIntegration: githubIntegrationRepo,
      llmProviders: llmProvidersRepo,
      incidents: incidentsRepo,
      securityTargets: securityTargetsRepo,
      securityAdvisories: securityAdvisoriesRepo,
    },
    services: {
      auth: authService,
      oauthProviders,
      workers: workerService,
      githubIntegration: githubIntegrationService,
      llmProvider: llmProviderService,
      incidents: incidentService,
      intel: intelService,
    },
    guards,
    fixturesRoot,
    jobs: { queue: jobQueue, incidentPipeline },
    close: () => {
      dbClient.close();
    },
  };
}
