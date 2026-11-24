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
import { createEngagementStep } from './modules/security-engine/workforce/engagementStep';
import { provisionResponseTeam } from './modules/security-engine/workforce/coreWorkers';
import type { SandboxExecutor } from './modules/security-engine/sandbox/dockerSandbox';
import { createIntakeStep } from './modules/security-engine/intel/intakeStep';
import {
  createIntelService,
  type IntelService,
} from './modules/security-engine/intel/intel.service';
import type { WorkerModelResolver } from './modules/security-engine/llm/modelRegistry';
import { createCostRecorder, type CostRecorder } from './modules/security-engine/llm/costRecorder';
import {
  createIncidentPipeline,
  createPublishStep,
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
  githubPublisherPort?: GitHubPublisherPort;
  worktreeResolver?: WorktreeResolver;
  /** P3 stable/candidate runner; absent in tests and when Docker is not wanted (no level 2). */
  deployment?: DeploymentPort;
  /** Shield Gateway server port (probes go through it); defaults to 4330. */
  gatewayPort?: number;
  /** ANTFLOW_DEMO: enables demo-only routes (canary scenarios). */
  demoEnabled?: boolean;
}

import { createNotificationOutboxWriter, type NotificationOutbox } from './modules/notifications/notifications.outbox';
import { createNotificationDispatcher } from './modules/notifications/notifications.dispatcher';
import { createInAppChannel } from './modules/notifications/channels/inAppChannel';
import { createOutboxDispatcherJob } from './jobs/outboxDispatcher';

import { createAutonomyPolicyReader, createPoliciesRepository, type PoliciesRepository } from './modules/policies/policies.repository';
import { createPoliciesService, type PoliciesService } from './modules/policies/policies.service';
import { createGitHubAppClient } from './modules/integrations/github/githubAppClient';
import { createGitHubPublisherPort, type GitHubPublisherPort, type WorktreeResolver } from './modules/integrations/github/githubPublisherPort';
import { createGitHubPublisher, type GitHubPublisher } from './modules/integrations/github/githubPublisher';
import { createPrStatusPoller } from './jobs/prStatusPoller';
import { createFindingWorktreeResolver } from './modules/integrations/github/findingWorktreeResolver';
import { createBenchRunsRepository } from './modules/security-engine/bench/benchRuns.repository';
import { createBadPatchBenchService, type BadPatchBenchService } from './modules/security-engine/bench/badPatchBench.service';
import { createGatewayControl, type GatewayControl } from './gateway/gatewayControl';
import { createContainmentRepository } from './modules/containment/containment.repository';
import { createContainmentService, type ContainmentService } from './modules/containment/containment.service';
import { createContainStep } from './modules/containment/containStep';
import { createContainmentJob } from './jobs/containmentJob';
import type { DeploymentPort } from './modules/deployment/deploymentPort';
import { createRolloutsRepository } from './modules/rollouts/rollouts.repository';
import { createRolloutController, type RolloutController } from './modules/rollouts/rolloutController';
import { createRolloutTicker } from './jobs/rolloutTicker';
import { createRolloutHooks, createRolloutStep } from './modules/rollouts/rolloutStep';
import { createIncidentMetrics, type IncidentMetricsService } from './modules/incidents/incidentMetrics';
import { createTrafficMonitor, type TrafficMonitor } from './modules/monitoring/trafficMonitor';
import { createCanaryScenarioService, type CanaryScenarioService } from './modules/security-engine/bench/canaryScenario.service';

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
    policies: PoliciesRepository;
  };
  services: {
    auth: AuthService;
    oauthProviders: OAuthProviderRegistry;
    workers: WorkerService;
    githubIntegration: GitHubIntegrationService;
    llmProvider: LlmProviderService;
    incidents: IncidentService;
    intel: IntelService;
    notifications: NotificationOutbox;
    policies: PoliciesService;
    githubPublisher: GitHubPublisher;
    bench: BadPatchBenchService;
    costRecorder: CostRecorder;
    containment: ContainmentService;
    rollouts: RolloutController;
    metrics: IncidentMetricsService;
    trafficMonitor: TrafficMonitor;
    /** Null unless ANTFLOW_DEMO is on. */
    canaryScenarios: CanaryScenarioService | null;
  };
  guards: ReturnType<typeof createAuthGuard>;
  /** Shield Gateway control surface (P3); the proxy server itself is started by server.ts. */
  gateway: GatewayControl;
  deployment: DeploymentPort | null;
  fixturesRoot: string;
  worktreesRoot: string;
  jobs: { queue: JobQueue; incidentPipeline: IncidentPipeline; outboxDispatcher: ReturnType<typeof createOutboxDispatcherJob>; prStatusPoller: ReturnType<typeof createPrStatusPoller>; containmentJob: ReturnType<typeof createContainmentJob>; rolloutTicker: ReturnType<typeof createRolloutTicker> };
  close: () => Promise<void>;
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

  // Late-bound: the worker service and worktrees root are created after the auth service.
  let provisionTeamForOrg: (input: { orgId: string; ownerPrincipalId: string; correlationId: string }) => Promise<void> =
    async () => undefined;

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
    onOrganizationCreated: (input) => provisionTeamForOrg(input),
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

  const notifications = createNotificationOutboxWriter({ dbClient, securityTargetsRepo, clock });
  const incidentService = createIncidentService({
    dbClient,
    incidentsRepo,
    assignmentRepo: assignments,
    workerRepo: workers,
    orgRepo: organizations,
    auditRepo: audits,
    clock,
    outboxWriter: options.outboxWriter ?? notifications,
  });
  const costRecorder = createCostRecorder({ dbClient, incidents: incidentService, clock });

  const fixturesRoot =
    options.fixturesRoot ??
    join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'targets');
  const worktreesRoot = join(dirname(fixturesRoot), '.antflow-worktrees');
  provisionTeamForOrg = async ({ orgId, ownerPrincipalId, correlationId }) => {
    const { failures } = await provisionResponseTeam(
      workerService,
      { orgId, actorId: ownerPrincipalId, correlationId },
      ownerPrincipalId,
      { workspaceRoot: worktreesRoot },
    );
    if (failures.length > 0) {
      // GET /workers self-heals the remainder; surface which roles failed (no secrets involved).
      throw new Error(`Response team provisioning incomplete for roles: ${failures.map((f) => f.slug).join(', ')}`);
    }
  };
  const policyRepo = createPoliciesRepository(dbClient);
  const policies = createPoliciesService({ dbClient, repo: policyRepo, targets: securityTargetsRepo, organizations, audits, clock });
  const appConfig = options.github?.app;
  const publisherClient = createGitHubAppClient({ appId: appConfig?.appId ?? '', slug: appConfig?.slug ?? '', privateKeyPem: appConfig?.privateKey ?? '', fetchImpl: options.githubFetchImpl ?? options.oauthFetchImpl, clock });
  const portForOrg = (orgId: string) => options.githubPublisherPort ?? createGitHubPublisherPort({ orgId, integration: githubIntegrationService, client: publisherClient });
  const worktreeResolver = options.worktreeResolver ?? createFindingWorktreeResolver({ worktreesRoot, fixturesRoot, targets: securityTargetsRepo });
  const rolloutsRepo = createRolloutsRepository(dbClient);
  const githubPublisher = createGitHubPublisher({ dbClient, incidents: incidentService, repo: incidentsRepo, targets: securityTargetsRepo, policies, organizations, audits, clock, portForOrg,
    worktreeResolver,
    // Staging canary results become Draft PR evidence.
    canaryFor: async (orgId, incidentId, findingId) => (await rolloutsRepo.listByIncident(orgId, incidentId)).find((r) => r.findingId === findingId) ?? null,
  });
  // Shield Gateway + level-1 containment (P3). Hits flow gateway -> containment via late binding.
  let onRuleHit: (input: { orgId: string; targetId: string; ruleId: string; atIso: string }) => void = () => undefined;
  const gateway = createGatewayControl({ dbClient, clock, tokenGenerator, onRuleHit: (hit) => onRuleHit(hit) });
  gateway.start();
  const containmentRepo = createContainmentRepository(dbClient);
  const containment = createContainmentService({
    dbClient, repo: containmentRepo, policies: policyRepo, incidents: incidentService,
    organizations, audits, clock, gateway, outbox: options.outboxWriter ?? notifications,
  });
  onRuleHit = (hit) => containment.recordHit(hit);
  void containment.restore().catch(() => { /* Gateway starts empty; the next activation re-syncs. */ });
  const containmentJob = createContainmentJob(containment, clock);
  containmentJob.start();
  // Pre-merge staging canary (P3). Never serves real users; rollback never touches containment.
  let resumePipeline: (orgId: string, incidentId: string) => void = () => undefined;
  const rollouts = createRolloutController({
    repo: rolloutsRepo, incidents: incidentService, incidentsRepo, targets: securityTargetsRepo,
    policies: policyRepo, audits, clock, gateway, deployment: options.deployment ?? null, worktreeResolver, fixturesRoot,
    gatewayBaseUrl: `http://127.0.0.1:${options.gatewayPort ?? 4330}`, outbox: options.outboxWriter ?? notifications,
    hooks: createRolloutHooks({ incidents: incidentService, resumePipeline: (orgId, incidentId) => resumePipeline(orgId, incidentId) }),
  });
  void rollouts.recover().catch(() => { /* Nothing to recover on a fresh DB. */ });
  const rolloutTicker = createRolloutTicker(rollouts);
  rolloutTicker.start();
  const prStatusPoller = createPrStatusPoller({ dbClient, incidents: incidentService, targets: securityTargetsRepo, audits, portForOrg,
    // Spec §3.9 step 7: the fix is merged, so containment is no longer needed.
    onResolved: (ctx, incidentId) => containment.liftForResolvedIncident(ctx, incidentId),
  });
  prStatusPoller.start();

  const resolveWorkerModel: WorkerModelResolver =
    options.resolveWorkerModel ??
    ((orgId, ref) => llmProviderService.resolveWorkerModel(orgId, ref));
  const jobQueue = createJobQueue({ concurrency: 2 });
  const incidentPipeline = createIncidentPipeline({
    incidents: incidentService,
    queue: jobQueue,
    steps: [...(options.pipelineSteps ?? [
      createIntakeStep({
        advisories: securityAdvisoriesRepo,
        workers: workerService,
        capabilityGrantRepository: capabilityGrants,
        auditRepository: audits,
        clock,
        fixturesRoot,
        worktreesRoot,
        resolveWorkerModel,
        costRecorder,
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
              costRecorder,
            }),
            // P3 level 1: arm gateway containment right after the exploit is confirmed.
            createContainStep({ containment }),
            // B9: Red <-> Blue engagement between exploit and publish; escalation stops publish.
            createEngagementStep({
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
              costRecorder,
              // P3: the signed AutonomyPolicy decides whether a verified stateless fix may canary.
              autonomyPolicies: createAutonomyPolicyReader(policyRepo),
            }),
          ]
        : []),
    ]),
    // P3: canary a verified level-2 fix on staging first; otherwise it falls through to publish.
    createRolloutStep({ rollouts, incidentsRepo }),
    createPublishStep(githubPublisher)],
  });
  // A passed staging canary resumes the pipeline so its finding is published as a Draft PR.
  resumePipeline = (orgId, incidentId) => { incidentPipeline.enqueue(orgId, incidentId); };
  // Bad Patch Bench (spec §3.6, M4). .patch files are not emitted by tsc, so the bench is read
  // from the source tree (resolves to backend/src/... from both src/ and dist/).
  const benchService = createBadPatchBenchService({
    queue: jobQueue,
    repo: createBenchRunsRepository(dbClient),
    targets: securityTargetsRepo,
    clock,
    sandbox: options.sandbox,
    fixturesRoot,
    worktreesRoot,
    benchRoot: join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'modules', 'security-engine', 'bench', 'bad-patches'),
    collectOrgSecrets: (orgId) => llmProviderService.collectOrgSecrets(orgId),
  });
  const benchSourceRoot = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'modules', 'security-engine', 'bench');
  const canaryScenarios = options.demoEnabled
    ? createCanaryScenarioService({
        queue: jobQueue, incidents: incidentService, targets: securityTargetsRepo, rollouts, containment,
        autonomyPolicies: createAutonomyPolicyReader(policyRepo), clock, sandbox: options.sandbox, fixturesRoot, worktreesRoot,
        benchRoot: join(benchSourceRoot, 'bad-patches'), scenariosRoot: join(benchSourceRoot, 'canary-scenarios'),
        collectOrgSecrets: (orgId) => llmProviderService.collectOrgSecrets(orgId),
      })
    : null;
  const metrics = createIncidentMetrics({ dbClient, incidents: incidentService, containmentRepo, rolloutsRepo, clock });
  const trafficMonitor = createTrafficMonitor({ dbClient, gateway, clock });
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

  const notificationDispatcher = createNotificationDispatcher({
    dbClient, channels: [createInAppChannel()], incidents: incidentService, audits, clock,
  });
  const outboxDispatcher = createOutboxDispatcherJob(notificationDispatcher);
  outboxDispatcher.start();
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
      policies: policyRepo,
    },
    services: {
      auth: authService,
      oauthProviders,
      workers: workerService,
      githubIntegration: githubIntegrationService,
      llmProvider: llmProviderService,
      incidents: incidentService,
      intel: intelService,
      notifications,
      policies,
      githubPublisher,
      bench: benchService,
      costRecorder,
      containment,
      rollouts,
      metrics,
      trafficMonitor,
      canaryScenarios,
    },
    guards,
    gateway,
    deployment: options.deployment ?? null,
    fixturesRoot,
    worktreesRoot,
    jobs: { queue: jobQueue, incidentPipeline, outboxDispatcher, prStatusPoller, containmentJob, rolloutTicker },
    close: async () => {
      await Promise.all([outboxDispatcher.stop(), prStatusPoller.stop(), containmentJob.stop(), rolloutTicker.stop()]);
      await gateway.stop();
      await options.deployment?.stopAll().catch(() => undefined);
      dbClient.close();
    },
  };
}
