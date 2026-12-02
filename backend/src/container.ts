import { homedir } from 'node:os';
import { createSystemsService, type SystemsService } from './platform/systems/systems.service';
import { createSystemOverridesRepository } from './platform/systems/systemOverrides.repository';
import { AsyncSemaphore } from './core/queue/asyncSemaphore';
import { dirname, join } from 'node:path';
import type { OAuthBackendConfig, SecurityEngineConfig } from './core/config';
import type { RequestContext } from './core/context';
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
import { createAuthRepository, type AuthRepository } from './platform/auth/auth.repository';
import { createAuthService, type AuthService } from './platform/auth/auth.service';
import { GitHubProvider } from './platform/auth/providers/github.provider';
import { OidcProvider } from './platform/auth/providers/oidc.provider';
import {
  createOAuthProviderRegistry,
  type OAuthProviderRegistry,
} from './platform/auth/providers/registry';
import {
  createGitHubIntegrationRepository,
  type GitHubIntegrationRepository,
} from './integrations/github/githubIntegration.repository';
import {
  createGitHubIntegrationService,
  type GitHubIntegrationService,
} from './integrations/github/githubIntegration.service';
import { createCampaignStep } from './workflow/pipeline/03-campaign.step';
import { createCampaignRepository } from './workforce/harness/campaign/campaign.repository';
import { createCampaignAgentRunRepository, type CampaignAgentRunRepository } from './workforce/harness/campaign/campaignAgentRuns.repository';
import { createMembersService, type MembersService } from './platform/auth/members.service';
import { createActivationRequestService, type ActivationRequestService } from './platform/governance/activationRequests';
import { createPlaybookVersionService, type PlaybookVersionService } from './workflow/campaign/playbookVersions.service';
import { shippedPlaybooks } from './workflow/campaign/catalog.service';
import { createFalsePositiveHandler, createSuppressionService, type SuppressionService } from './workflow/campaign/suppression';
import { createSecretRedactor } from './engine/guardrails/secretRedactor';
import { createRulesOfEngagementRepository } from './platform/targets/rulesOfEngagement.repository';
import { createRulesOfEngagementService, type RulesOfEngagementService } from './platform/targets/rulesOfEngagement.service';
import { createCampaignBlackboardRepository } from './workforce/harness/campaign/campaignBlackboard';
import { judgePatch, type TargetCampaignDeps } from './workflow/campaign/targetCampaign';
import { createEngagementStep } from './workflow/pipeline/05-engagement.step';
import { createGatekeeperReviewer } from './workforce/roles/security-gatekeeper/gatekeeperReview';
import { provisionResponseTeam } from './platform/workers/coreWorkers';
import type { SandboxExecutor } from './engine/sandbox/dockerSandbox';
import { TargetSandboxImageBuilder } from './engine/sandbox/targetImageBuilder';
import { validateGatewayUpstreamUrl } from './platform/targets/pipelineConfig';
import { collectTargetSecretsForOrg, decryptTargetDotEnv } from './platform/targets/targetEnvVault';
import { buildSecurityCodeGraph } from './engine/code-graph';
import type { SecurityCodeGraph } from './engine/code-graph/types';
import type { ContextualTargetContext } from './workflow/signals/intel/contextualRisk';
import { registerSharedWatchdogRuntime } from './api/v1/security/shared';
import {
  createIntelService,
  type IntelService,
} from './workflow/signals/intel/intel.service';
import type { WorkerModelResolver } from './integrations/llm/modelRegistry';
import { createCostRecorder, type CostRecorder } from './integrations/llm/costRecorder';
import {
  createIncidentPipeline,
  createPublishStep,
  type IncidentPipeline,
  type IncidentPipelineStep,
} from './workflow/pipeline/incidentPipeline';
import { createJobQueue, type JobQueue } from './core/queue/jobQueue';
import { createOsvClient, type OsvClient } from './workflow/signals/intel/osvClient';
import {
  createOsvWatchdogJob,
  WATCHDOG_INTERVAL_MS,
  type WatchdogStatusSnapshot,
  type WatchdogTickResult,
} from './workflow/signals/intel/osvWatchdog.job';
import {
  createWatchdogRepository,
  type WatchdogPollTrigger,
} from './workflow/signals/intel/watchdogConfig.repository';
import {
  createThreatWatchdogService,
  type ThreatWatchdogService,
} from './workflow/signals/intel/threatWatchdog.service';
import {
  createSecurityAdvisoriesRepository,
  type SecurityAdvisoriesRepository,
} from './workflow/signals/intel/advisories.repository';
import {
  createSecurityTargetsRepository,
  type SecurityTargetRecord,
  type SecurityTargetsRepository,
} from './platform/targets/targets.repository';
import {
  createIncidentsRepository,
  type IncidentsRepository,
} from './workflow/incident/incidents.repository';
import {
  createIncidentService,
  type IncidentService,
  type NotificationOutboxWriter,
} from './workflow/incident/incidents.service';
import {
  createLlmProviderRepository,
  type LlmProviderRepository,
} from './integrations/llm/llmProvider.repository';
import {
  createLlmProviderService,
  type LlmProviderService,
} from './integrations/llm/llmProvider.service';
import { createWorkerService, type WorkerService } from './platform/workers/workers.service';
import {
  createAssignmentRepository,
  type AssignmentRepository,
} from './platform/workers/assignment.repository';
import { createAuditRepository, type AuditRepository } from './core/auditRepository';
import {
  createCapabilityGrantRepository,
  type CapabilityGrantRepository,
} from './platform/workers/capabilityGrant.repository';
import {
  createOrganizationRepository,
  type OrganizationRepository,
} from './platform/auth/organization.repository';
import { createWorkerRepository, type WorkerRepository } from './platform/workers/worker.repository';
import {
  readManagedSource,
  TargetOnboardingService,
} from './platform/targets/targetOnboarding.service';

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
  targetsRoot?: string;
  /** Test override; by default workers resolve their model from the admin-curated DB catalog. */
  resolveWorkerModel?: WorkerModelResolver;
  /** Needed for the exploit step; without it the pipeline ends after reachability. */
  sandbox?: SandboxExecutor;
  targetImageBuilder?: TargetSandboxImageBuilder;
  pipelineSteps?: readonly IncidentPipelineStep[];
  githubPublisherPort?: GitHubPublisherPort;
  worktreeResolver?: WorktreeResolver;
  /** P3 stable/candidate runner; absent in tests and when Docker is not wanted (no level 2). */
  deployment?: DeploymentPort;
  /** Shield Gateway server port (probes go through it); defaults to 4330. */
  gatewayPort?: number;
  /** ANTFLOW_ANOMALY: runs the Flow C anomaly job (heuristics + LLM triage -> runtime incidents). */
  anomalyEnabled?: boolean;
  /** ANTFLOW_WATCHDOG: polls OSV for every target's locked versions (Flow A automatic). */
  watchdog?: { enabled: boolean; intervalMs: number };
  /** Test override for the OSV client used by the watchdog. */
  osvClient?: Pick<OsvClient, 'queryBatch' | 'getVuln'>;
  /** ANTFLOW_SLACK_WEBHOOK_URL: enables the Slack adapter and org-wide Slack routing. */
  slackWebhookUrl?: string;
  fleetGraphService?: FleetGraphService;
  /** ANTFLOW_CAMPAIGN_STEP_BUDGET / ANTFLOW_MAX_CONCURRENT_CAMPAIGNS (plan phase 0.2/0.3). */
  campaign?: SecurityEngineConfig['campaign'];
  /** ANTFLOW_MAX_CONCURRENT_SANDBOXES (cap 2): also the ceiling on live system instances (§14.9). */
  sandboxMaxConcurrent?: number;
}

export interface RuntimeStatusSnapshot {
  watchdog: { enabled: boolean } & WatchdogStatusSnapshot;
  anomaly: { enabled: boolean; windowSeconds: number };
  auditScheduler: { enabled: boolean; scheduledHour: number };
  gateway: {
    port: number;
    listening: boolean;
    servingTargetsCount: number;
  };
  sandbox: { enabled: boolean };
  notifications: { inApp: boolean; slackConfigured: boolean };
}

import { createNotificationOutboxWriter, type NotificationOutbox } from './platform/notifications/notifications.outbox';
import { createNotificationDispatcher } from './platform/notifications/notifications.dispatcher';
import { createSlackChannel } from './platform/notifications/channels/slackChannel';
import { createInAppChannel } from './platform/notifications/channels/inAppChannel';
import { createOutboxDispatcherJob } from './platform/notifications/outboxDispatcher.job';

import { createAutonomyPolicyReader, createPoliciesRepository, type PoliciesRepository } from './platform/policies/policies.repository';
import { createPoliciesService, type PoliciesService } from './platform/policies/policies.service';
import { createGitHubAppClient } from './integrations/github/githubAppClient';
import { createGitHubPublisherPort, type GitHubPublisherPort, type WorktreeResolver } from './integrations/github/githubPublisherPort';
import { createGitHubPublisher, type GitHubPublisher } from './integrations/github/githubPublisher';
import { createPrStatusPoller } from './integrations/github/prStatusPoller.job';
import { createFindingWorktreeResolver } from './platform/targets/findingWorktreeResolver';
import { createGatewayControl, type GatewayControl } from './shield/gateway/gatewayControl';
import { createContainmentRepository } from './shield/containment/containment.repository';
import { createContainmentService, type ContainmentService } from './shield/containment/containment.service';
import { createContainStep } from './workflow/pipeline/04-contain.step';
import { createContainmentJob } from './shield/containment/containment.job';
import { createContainmentOfficerPort, createContainmentReviewer } from './workforce/roles/containment-officer/containmentReview';
import type { DeploymentPort } from './shield/deployment/deploymentPort';
import { createRolloutsRepository } from './shield/rollouts/rollouts.repository';
import { createRolloutController, type RolloutController } from './shield/rollouts/rolloutController';
import { createRolloutTicker } from './shield/rollouts/rolloutTicker.job';
import { createRolloutHooks, createRolloutStep } from './workflow/pipeline/06-rollout.step';
import { createIncidentMetrics, type IncidentMetricsService } from './workflow/incident/incidentMetrics';
import { createTrafficMonitor, type TrafficMonitor } from './workflow/signals/runtime/trafficMonitor';
import { createTelemetryService, type TelemetryService } from './workflow/signals/runtime/telemetry.service';
import { createAnomalyJob, registerSharedAnomalyRetriager } from './workflow/signals/runtime/anomaly.job';
import { createHuntService } from './workflow/signals/runtime/hunt';
import { createAuditService, prepareAuditWorkspace, type AuditService } from './workflow/signals/audit/audits.service';
import { createFindingFeedbackRepository } from './workflow/incident/findingFeedback.repository';
import { createFindingFeedbackService, type FindingFeedbackService } from './workflow/incident/findingFeedback.service';
import { createBusinessInvariantsRepository } from './workflow/campaign/businessInvariants.repository';
import { createBusinessInvariantsService, type BusinessInvariantsService } from './workflow/campaign/businessInvariants.service';
import { createCampaignViewService, type CampaignViewService } from './workflow/campaign/campaignView.service';
import { createCampaignSteeringService, type CampaignSteeringService } from './workflow/campaign/campaignSteering.service';
import {
  createSkillImprovementService,
  type SkillImprovementService,
} from './workflow/campaign/skillImprovement.service';
import { createMissedBugsService, type MissedBugsService } from './workflow/campaign/missedBugs.service';
import { createVexRepository } from './workflow/campaign/vex.repository';
import { createVexService, type VexService } from './workflow/campaign/vex.service';
import { createAdvisoryChainService, type AdvisoryChainService } from './workflow/campaign/advisoryChain';
import { defaultArchitectureProfileStore } from './platform/targets/architectureMemory';
import { createSkillVersionsRepository } from './workforce/skills/skillVersions.repository';
import { createJudgeEvidenceRepository, type JudgeEvidenceRepository } from './workforce/roles/arbiter/judgeEvidence.repository';
import { createAuditRunsRepository } from './workflow/signals/audit/audits.repository';
import { createAuditScheduler } from './workflow/signals/audit/auditScheduler.job';
import { createAnomalyClustersRepository, type AnomalyClustersRepository } from './workflow/signals/runtime/anomalyClusters.repository';
import {
  FleetGraphService,
  registerSharedFleetGraphService,
} from './platform/fleet/fleetGraph.service';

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
    auth: AuthRepository;
    githubIntegration: GitHubIntegrationRepository;
    llmProviders: LlmProviderRepository;
    incidents: IncidentsRepository;
    securityTargets: SecurityTargetsRepository;
    securityAdvisories: SecurityAdvisoriesRepository;
    policies: PoliciesRepository;
    anomalyClusters: AnomalyClustersRepository;
    judgeEvidence: JudgeEvidenceRepository;
    campaignAgentRuns: CampaignAgentRunRepository;
  };
  services: {
    auth: AuthService;
    members: MembersService;
    oauthProviders: OAuthProviderRegistry;
    workers: WorkerService;
    githubIntegration: GitHubIntegrationService;
    llmProvider: LlmProviderService;
    incidents: IncidentService;
    intel: IntelService;
    auditRuns: AuditService;
    findingFeedback: FindingFeedbackService;
    businessInvariants: BusinessInvariantsService;
    campaignViews: CampaignViewService;
    campaignSteering: CampaignSteeringService;
    rulesOfEngagement: RulesOfEngagementService;
    suppressions: SuppressionService;
    playbookVersions: PlaybookVersionService;
    activationRequests: ActivationRequestService;
    skillImprovement: SkillImprovementService;
    missedBugs: MissedBugsService;
    vex: VexService;
    systems: SystemsService;
    advisoryChain: AdvisoryChainService;
    notifications: NotificationOutbox;
    policies: PoliciesService;
    githubPublisher: GitHubPublisher;
    costRecorder: CostRecorder;
    containment: ContainmentService;
    rollouts: RolloutController;
    metrics: IncidentMetricsService;
    trafficMonitor: TrafficMonitor;
    telemetry: TelemetryService;
    fleetGraph: FleetGraphService;
    runtimeStatus: (orgId?: string) => RuntimeStatusSnapshot;
    triggerWatchdogPoll: (
      ctx: RequestContext,
      opts?: { trigger?: WatchdogPollTrigger; targetIds?: string[] },
    ) => Promise<WatchdogTickResult>;
    threatWatchdog: ThreatWatchdogService;
  };
  guards: ReturnType<typeof createAuthGuard>;
  /** Shield Gateway control surface (P3); the proxy server itself is started by server.ts. */
  gateway: GatewayControl;
  /** Marks whether the loopback Shield Gateway HTTP server is currently listening. */
  setGatewayListening: (listening: boolean) => void;
  targetImageBuilder: TargetSandboxImageBuilder | undefined;
  /** What a red-team campaign / Arbiter re-confirmation runs with; null without a sandbox. */
  campaignDeps: TargetCampaignDeps | null;
  deployment: DeploymentPort | null;
  targetsRoot: string;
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

  // Validated here, so a bad webhook URL fails startup instead of every delivery.
  const slackChannel = options.slackWebhookUrl
    ? createSlackChannel({ webhookUrl: options.slackWebhookUrl, webAppUrl: options.oauth?.webAppUrl })
    : null;
  const notifications = createNotificationOutboxWriter({ dbClient, securityTargetsRepo, clock, orgSlack: slackChannel !== null });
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

  // Onboarded repos live outside the source tree (ANTFLOW_TARGETS_ROOT); worktrees sit beside them.
  const targetsRoot = options.targetsRoot ?? join(homedir(), '.local', 'share', 'antflow', 'targets');
  const worktreesRoot = join(dirname(targetsRoot), 'worktrees');
  const fleetGraphService =
    options.fleetGraphService ??
    new FleetGraphService({
      targetsRoot,
      targetsRepo: securityTargetsRepo,
      vaultCrypto,
    });
  registerSharedFleetGraphService(securityTargetsRepo, fleetGraphService);
  const systems = createSystemsService({
    targetsRepo: securityTargetsRepo,
    overrides: createSystemOverridesRepository(dbClient),
    fleetGraph: async (orgId) => (await fleetGraphService.getFleetGraph(orgId)).fleet,
    audits,
    clock,
  });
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
  const worktreeResolver = options.worktreeResolver ?? createFindingWorktreeResolver({ worktreesRoot, targetsRoot, targets: securityTargetsRepo });
  const rolloutsRepo = createRolloutsRepository(dbClient);
  const judgeEvidence = createJudgeEvidenceRepository(dbClient);
  const githubPublisher = createGitHubPublisher({ judgeEvidence, dbClient, incidents: incidentService, repo: incidentsRepo, targets: securityTargetsRepo, policies, organizations, audits, clock, portForOrg,
    worktreeResolver,
    // Staging canary results become Draft PR evidence.
    canaryFor: async (orgId, incidentId, findingId) => (await rolloutsRepo.listByIncident(orgId, incidentId)).find((r) => r.findingId === findingId) ?? null,
  });
  // Shield Gateway + level-1 containment (P3). Hits flow gateway -> containment via late binding.
  let onRuleHit: (input: { orgId: string; targetId: string; ruleId: string; atIso: string }) => void = () => undefined;
  const gateway = createGatewayControl({ dbClient, clock, tokenGenerator, onRuleHit: (hit) => onRuleHit(hit) });
  gateway.start();
  const containmentRepo = createContainmentRepository(dbClient);
  const containmentReviewer = createContainmentReviewer({
    dbClient, repo: containmentRepo, clock,
    officer: createContainmentOfficerPort({
      workers: workerService, capabilityGrantRepository: capabilityGrants, auditRepository: audits, clock, worktreesRoot,
      // Late-bound: the resolver is built further down, the review only runs after startup.
      resolveWorkerModel: (orgId, ref, effort) => resolveWorkerModel(orgId, ref, effort),
      costRecorder,
      accountableHumanOf: async (ctx, incidentId) => (await incidentService.get(ctx, incidentId)).incident.accountableHumanId,
    }),
    onError: (scope, summary) => process.emitWarning(summary, { type: 'AntflowBackgroundJob', code: scope }),
  });
  const hunt = createHuntService({
    dbClient, incidents: incidentService, workers: workerService, capabilityGrantRepository: capabilityGrants,
    auditRepository: audits, clock, worktreesRoot, outbox: options.outboxWriter ?? notifications,
  });
  const containment = createContainmentService({
    dbClient, repo: containmentRepo, policies: policyRepo, incidents: incidentService,
    organizations, audits, clock, gateway, outbox: options.outboxWriter ?? notifications,
    onActivated: (ctx, action) => {
      // Spec §3.4: once a rule is live, the Triage & Hunt Analyst replays it over stored traffic.
      void hunt.runHunt(ctx, { incidentId: action.incidentId, rule: action.rule }).catch(() => {
        /* Best effort: the incident keeps huntSummary 'not_run' and the gate audit records any denial. */
      });
    },
    onProposed: (ctx, action) => {
      void containmentReviewer.reviewContainment(ctx, action).catch(() => {
        /* Advisory only: the human decides with or without the review. */
      });
    },
  });
  onRuleHit = (hit) => containment.recordHit(hit);
  void securityTargetsRepo
    .listAll()
    .then((allTargets) => {
      for (const target of allTargets) {
        const upstream = target.manifest.production?.upstreamUrl;
        if (!upstream) continue;
        try {
          const validated = validateGatewayUpstreamUrl(upstream);
          gateway.setUpstreams(target.orgId, target.targetId, {
            stable: new URL(validated),
            candidate: null,
            businessRoutes: target.manifest.deployment?.businessRoutes,
          });
        } catch {
          // Ignore invalid/internal upstream URLs on startup
        }
      }
    })
    .catch(() => undefined);
  void containment.restore().catch(() => { /* Gateway starts empty; the next activation re-syncs. */ });
  const containmentJob = createContainmentJob(containment, clock);
  containmentJob.start();
  // Pre-merge staging canary (P3). Never serves real users; rollback never touches containment.
  let resumePipeline: (orgId: string, incidentId: string) => void = () => undefined;
  const rollouts = createRolloutController({
    repo: rolloutsRepo, incidents: incidentService, incidentsRepo, targets: securityTargetsRepo,
    policies: policyRepo, audits, clock, gateway, deployment: options.deployment ?? null, worktreeResolver, targetsRoot,
    gatewayBaseUrl: `http://127.0.0.1:${options.gatewayPort ?? 4330}`, outbox: options.outboxWriter ?? notifications,
    hooks: createRolloutHooks({ incidents: incidentService, resumePipeline: (orgId, incidentId) => resumePipeline(orgId, incidentId) }),
  });
  void rollouts.recover().catch(() => { /* Nothing to recover on a fresh DB. */ });
  const rolloutTicker = createRolloutTicker(rollouts);
  rolloutTicker.start();
  const prStatusPoller = createPrStatusPoller({ dbClient, incidents: incidentService, targets: securityTargetsRepo, audits, portForOrg,
    // Spec §3.9 step 7: the fix is merged, so containment is no longer needed.
  });
  prStatusPoller.start();

  const resolveWorkerModel: WorkerModelResolver =
    options.resolveWorkerModel ??
    ((orgId, ref, effort) => llmProviderService.resolveWorkerModel(orgId, ref, effort));
  const targetImageBuilder = options.targetImageBuilder;
  const collectOrgSecrets = async (orgId: string): Promise<string[]> => {
    const [llmSecrets, targetSecrets] = await Promise.all([
      llmProviderService.collectOrgSecrets(orgId),
      collectTargetSecretsForOrg(orgId, securityTargetsRepo, vaultCrypto),
    ]);
    return [...new Set([...llmSecrets, ...targetSecrets])];
  };
  const jobQueue = createJobQueue({ concurrency: 2 });
  const campaigns = createCampaignRepository(dbClient);
  const campaignAgentRuns = createCampaignAgentRunRepository(dbClient);
  const rulesOfEngagementRepo = createRulesOfEngagementRepository(dbClient);
  const rulesOfEngagement = createRulesOfEngagementService({ repo: rulesOfEngagementRepo, targets: securityTargetsRepo, audits, clock });
  const suppressions = createSuppressionService({ dbClient, clock });
  const playbookVersions = createPlaybookVersionService({ dbClient, audits, clock, shipped: shippedPlaybooks });
  const campaignSlots = new AsyncSemaphore(options.campaign?.maxConcurrent ?? 1);
  // Design §14.9: a system instance (exploration or judge) is one sandbox run, whatever its member count.
  const systemSlots = new AsyncSemaphore(Math.min(2, Math.max(1, options.sandboxMaxConcurrent ?? 2)));
  const campaignBlackboard = createCampaignBlackboardRepository(dbClient);
  const businessInvariantsRepo = createBusinessInvariantsRepository(dbClient);
  const skillVersionsRepo = createSkillVersionsRepository(dbClient);
  const skillImprovement = createSkillImprovementService({
    workers: workerService, capabilityGrantRepository: capabilityGrants, clock, resolveWorkerModel, worktreesRoot,
    repo: skillVersionsRepo, architectureMemory: defaultArchitectureProfileStore, collectOrgSecrets,
    onError: (scope, summary) => process.emitWarning(summary, { type: 'AntflowBackgroundJob', code: scope }),
    // No answer-keyed regression target ships with the repo, so a skill version's regression fails
    // honestly and an agent-proposed skill is never activated without one.
  });
  const campaignDeps: TargetCampaignDeps | null = options.sandbox
    ? {
        workers: workerService,
        targets: securityTargetsRepo,
        capabilityGrantRepository: capabilityGrants,
        auditRepository: audits,
        clock,
        sandbox: options.sandbox,
        targetImageBuilder,
        vaultCrypto,
        targetsRoot,
        worktreesRoot,
        collectOrgSecrets,
        resolveWorkerModel,
        costRecorder,
        fleetGraphService,
        campaigns,
        agentRuns: campaignAgentRuns, campaignSlots, systemSlots, rulesOfEngagement: rulesOfEngagementRepo, suppressions, playbookVersions, ...(options.campaign ? { campaignStepBudget: options.campaign.stepBudget } : {}),
        blackboard: campaignBlackboard,
        judgeEvidence,
        businessInvariants: businessInvariantsRepo,
        skillVersions: skillVersionsRepo,
        onCandidatesConfirmed: (ctx, targetId, accountableHumanId, confirmed) => {
          for (const candidate of confirmed) {
            skillImprovement.trigger(ctx, { targetId, accountableHumanId, trigger: { kind: 'finding_confirmed', ref: candidate.id, candidate } });
          }
        },
      }
    : null;
  const missedBugs = createMissedBugsService({
    dbClient,
    targets: securityTargetsRepo,
    clock,
    skillImprovement,
    collectOrgSecrets,
  });
  const incidentPipeline = createIncidentPipeline({
    incidents: incidentService,
    queue: jobQueue,
    // Design §6: advisory intake and reachability run in the advisory chain before any incident
    // exists, so the pipeline starts at the campaign step.
    steps: [...(options.pipelineSteps ?? [
      ...(options.sandbox && campaignDeps
        ? [
            createCampaignStep(campaignDeps),
            // P3 level 1: arm gateway containment right after the exploit is confirmed.
            createContainStep({ containment }),
            // B9: Red <-> Blue engagement between exploit and publish; escalation stops publish.
            createEngagementStep({
              workers: workerService,
              targets: securityTargetsRepo,
              systems,
              capabilityGrantRepository: capabilityGrants,
              auditRepository: audits,
              clock,
              sandbox: options.sandbox,
              targetImageBuilder,
              vaultCrypto,
              targetsRoot,
              worktreesRoot,
              collectOrgSecrets,
              resolveWorkerModel,
              costRecorder,
              fleetGraphService,
              skillVersions: skillVersionsRepo,
              campaigns,
              blackboard: campaignBlackboard,
              judgePatch: (input) => judgePatch(campaignDeps!, input),
              onJudgeBypass: (ctx, { targetId, accountableHumanId, ...rest }) =>
                skillImprovement.trigger(ctx, { targetId, accountableHumanId, trigger: { kind: 'judge_bypass', ...rest } }),
              // P3: the signed AutonomyPolicy decides whether a verified stateless fix may canary.
              autonomyPolicies: createAutonomyPolicyReader(policyRepo),
              gatekeeper: createGatekeeperReviewer({
                workers: workerService, capabilityGrantRepository: capabilityGrants, auditRepository: audits, clock,
                worktreesRoot, resolveWorkerModel, costRecorder, fleetGraphService, collectOrgSecrets,
                onError: (scope, summary) => process.emitWarning(summary, { type: 'AntflowBackgroundJob', code: scope }),
              }),
            }),
          ]
        : []),
    ]),
    // P3: canary a verified level-2 fix on staging first; otherwise it falls through to publish.
    createRolloutStep({ rollouts, incidentsRepo }),
    createPublishStep(githubPublisher)],
  });
  const vexRepo = createVexRepository(dbClient);
  const vex = createVexService({ repo: vexRepo, clock, collectOrgSecrets });
  const advisoryChain = createAdvisoryChainService({
    vex: vexRepo,
    advisories: securityAdvisoriesRepo,
    incidents: incidentService,
    systems,
    pipeline: incidentPipeline,
    workers: workerService,
    targets: securityTargetsRepo,
    capabilityGrantRepository: capabilityGrants,
    auditRepository: audits,
    clock,
    resolveWorkerModel,
    collectOrgSecrets,
    sandbox: options.sandbox,
    targetImageBuilder,
    vaultCrypto,
    targetsRoot,
    worktreesRoot,
    costRecorder,
    fleetGraphService,
    campaigns,
    agentRuns: campaignAgentRuns, campaignSlots, systemSlots, rulesOfEngagement: rulesOfEngagementRepo, suppressions, playbookVersions, ...(options.campaign ? { campaignStepBudget: options.campaign.stepBudget } : {}),
    blackboard: campaignBlackboard,
    judgeEvidence,
    businessInvariants: businessInvariantsRepo,
    skillVersions: skillVersionsRepo,
    onCandidatesConfirmed: campaignDeps?.onCandidatesConfirmed,
    onError: (scope, summary) => process.emitWarning(summary, { type: 'AntflowBackgroundJob', code: scope }),
  });
  // A passed staging canary resumes the pipeline so its finding is published as a Draft PR.
  resumePipeline = (orgId, incidentId) => { incidentPipeline.enqueue(orgId, incidentId); };
  const metrics = createIncidentMetrics({ dbClient, incidents: incidentService, containmentRepo, rolloutsRepo, clock });
  const trafficMonitor = createTrafficMonitor({ dbClient, gateway, clock });
  const telemetry = createTelemetryService({
    dbClient,
    gateway,
    clock,
    watchdogEnabled: Boolean(options.watchdog?.enabled),
    anomalyEnabled: Boolean(options.anomalyEnabled),
    maxConcurrentSandboxes: Math.min(2, Math.max(1, options.sandboxMaxConcurrent ?? 2)),
  });
  const anomalyClusters = createAnomalyClustersRepository(dbClient);
  const anomalyJob = createAnomalyJob({
    dbClient, clock, gateway, targets: securityTargetsRepo, repo: anomalyClusters,
    incidents: incidentService, pipeline: incidentPipeline, workers: workerService,
    capabilityGrantRepository: capabilityGrants, auditRepository: audits, resolveWorkerModel,
    collectOrgSecrets, vaultCrypto, fleetGraphService,
    targetsRoot, worktreesRoot,
    // Plan 6.10: a likely attack starts a focused campaign; the audit service is built below and
    // only called at run time.
    startFocusedRun: (ctx, input) =>
      auditRunsService.start(ctx, { targetId: input.targetId, auditScope: 'full_service' }, { trigger: 'runtime', focus: input.focus }),
    campaignRunning: async (orgId, auditRunId) => (await auditRunsRepo.get(orgId, auditRunId))?.status === 'running',
    onError: (scope, summary) => process.emitWarning(summary, { type: 'AntflowBackgroundJob', code: scope }),
  });
  registerSharedAnomalyRetriager(anomalyClusters, anomalyJob.reTriageCluster);
  if (options.anomalyEnabled) {
    anomalyJob.start();
  }
  const auditRunsRepo = createAuditRunsRepository(dbClient);
  const auditRunsService = createAuditService({
    repo: auditRunsRepo, targets: securityTargetsRepo, incidents: incidentService,
    pipeline: incidentPipeline, workers: workerService, capabilityGrantRepository: capabilityGrants, auditRepository: audits,
    clock, resolveWorkerModel, collectOrgSecrets, vaultCrypto,
    targetsRoot, worktreesRoot, costRecorder, fleetGraphService,
    sandbox: options.sandbox, targetImageBuilder, campaigns, agentRuns: campaignAgentRuns, campaignSlots, systemSlots, rulesOfEngagement: rulesOfEngagementRepo, suppressions, playbookVersions, ...(options.campaign ? { campaignStepBudget: options.campaign.stepBudget } : {}), blackboard: campaignBlackboard,
    judgeEvidence, businessInvariants: businessInvariantsRepo, skillVersions: skillVersionsRepo,
    systems,
    onError: (scope, summary) => process.emitWarning(summary, { type: 'AntflowBackgroundJob', code: scope }),
  });
  // Design §10.1 four-eyes: every learned artifact (suppression rule, skill version, playbook
  // version) becomes active only through an activation request decided by someone other than a
  // human proposer. The handler runs first; a failing activator leaves the request pending.
  const activationRequests = createActivationRequestService({
    dbClient,
    audits,
    clock,
    handlers: {
      suppression_rule: {
        activate: async (ctx, id) => void (await suppressions.setStatus(ctx, id, 'active')),
        reject: async (ctx, id) => void (await suppressions.setStatus(ctx, id, 'rejected')),
      },
      playbook_version: {
        activate: async (ctx, id) => void (await playbookVersions.activate(ctx, id)),
        reject: async (ctx, id) => void (await playbookVersions.reject(ctx, id)),
      },
      skill_version: {
        activate: async (ctx, id) => void (await skillImprovement.approve(ctx, id)),
        reject: async (ctx, id) => void (await skillImprovement.reject(ctx, id)),
      },
    },
  });
  const findingFeedback = createFindingFeedbackService({
    repo: createFindingFeedbackRepository(dbClient),
    incidents: incidentService,
    clock,
    onFalsePositive: createFalsePositiveHandler({
      suppressions,
      activation: activationRequests,
      architectureMemory: defaultArchitectureProfileStore,
      redact: async (orgId, text) => createSecretRedactor(await collectOrgSecrets(orgId)).redact(text),
    }),
  });
  const businessInvariants = createBusinessInvariantsService({ repo: businessInvariantsRepo, targets: securityTargetsRepo, clock });
  const campaignViews = createCampaignViewService({
    campaigns,
    blackboard: campaignBlackboard,
    agentRuns: campaignAgentRuns,
    judgeEvidence,
    collectOrgSecrets,
  });
  const campaignSteering = createCampaignSteeringService({
    campaigns,
    blackboard: campaignBlackboard,
    audits,
    clock,
    collectOrgSecrets,
  });
  // Only targets whose manifest opts in (auditSchedule != 'off') are ever audited on a schedule.
  const auditScheduler = createAuditScheduler({
    targets: securityTargetsRepo, runs: auditRunsRepo, audits: auditRunsService, clock,
    systemOf: async (orgId, targetId) => (await systems.forTarget(orgId, targetId)).systemId,
    log: (line) => process.emitWarning(line, { type: 'AntflowBackgroundJob', code: 'audit-scheduler' }),
  });
  auditScheduler.start();
  const watchdogRepo = createWatchdogRepository(dbClient);
  const osvClient = options.osvClient ?? createOsvClient();
  const resolveTargetContext = async (
    orgId: string,
    target: SecurityTargetRecord,
    targetRoot: string,
  ): Promise<ContextualTargetContext> => {
    let graph: SecurityCodeGraph | null = null;
    if (target.manifest.runtime.language !== 'other') {
      try {
        let envOverrides: Readonly<Record<string, string>> | undefined;
        if (securityTargetsRepo.getEncryptedEnv) {
          const encrypted = await securityTargetsRepo.getEncryptedEnv(orgId, target.targetId);
          const parsed = decryptTargetDotEnv(vaultCrypto, encrypted);
          if (parsed) envOverrides = parsed.envMap;
        }
        graph = buildSecurityCodeGraph({
          workspaceRoot: targetRoot,
          targetId: target.targetId,
          auditScope: 'full_service',
          sourceRoots: target.manifest.sourceRoots,
          envFile: target.manifest.runtime.envFile,
          ...(envOverrides ? { envOverrides } : {}),
        });
      } catch {
        graph = null;
      }
    }

    let crossServiceTrustGapCount = 0;
    let crossServiceAttackPathCount = 0;
    try {
      const { fleet } = await fleetGraphService.getFleetGraph(orgId);
      crossServiceTrustGapCount = fleet.trustGaps.filter(
        (g) => g.producerServiceId === target.targetId || g.consumerServiceId === target.targetId,
      ).length;
      crossServiceAttackPathCount = fleet.crossServiceAttackPaths.filter(
        (p) => p.producerServiceId === target.targetId || p.consumerServiceId === target.targetId,
      ).length;
    } catch {
      // Fleet graph unavailable — keep cross-service blast radius counts at 0.
    }

    let recentGatewayRequests = 0;
    try {
      recentGatewayRequests = (await trafficMonitor.summary(orgId, target.targetId, 3600)).requests;
    } catch {
      recentGatewayRequests = 0;
    }

    return {
      targetId: target.targetId,
      targetRoot,
      manifest: target.manifest,
      graph,
      crossServiceTrustGapCount,
      crossServiceAttackPathCount,
      recentGatewayRequests,
    };
  };

  const intelService = createIntelService({
    advisories: securityAdvisoriesRepo,
    targets: securityTargetsRepo,
    incidents: incidentService,
    clock,
    targetsRoot,
    advisoryChain,
    watchdogRepo,
    resolveTargetContext,
  });
  const osvWatchdogJob = createOsvWatchdogJob(
    {
      targets: securityTargetsRepo,
      advisories: securityAdvisoriesRepo,
      incidents: incidentService,
      vex: vexRepo,
      intel: intelService,
      osv: osvClient,
      clock,
      targetsRoot,
      watchdogRepo,
      resolveTargetContext,
      log: (line) => process.emitWarning(line, { type: 'AntflowBackgroundJob', code: 'osv-watchdog' }),
    },
    options.watchdog?.intervalMs ?? WATCHDOG_INTERVAL_MS,
  );
  registerSharedWatchdogRuntime(securityTargetsRepo, {
    watchdogRepo,
    osvClient,
    osvWatchdogJob,
  });
  if (options.watchdog?.enabled) {
    osvWatchdogJob.start();
  }

  let gatewayListening = false;
  const setGatewayListening = (listening: boolean): void => {
    gatewayListening = listening;
  };

  const runtimeStatus = (orgId?: string): RuntimeStatusSnapshot => {
    const orgWatchdogCfg = orgId
      ? (dbClient.raw
          .prepare('SELECT enabled, paused, interval_minutes FROM watchdog_configs WHERE org_id = ? LIMIT 1')
          .get(orgId) as { enabled: number; paused: number; interval_minutes: number } | undefined)
      : undefined;
    const osvStatus = osvWatchdogJob.status(orgId);
    const orgAutoActive = Boolean(orgWatchdogCfg && orgWatchdogCfg.enabled === 1 && orgWatchdogCfg.paused === 0);
    return {
      watchdog: {
        enabled: Boolean(options.watchdog?.enabled) || orgAutoActive,
        ...osvStatus,
        ...(orgAutoActive && !options.watchdog?.enabled && orgWatchdogCfg
          ? { intervalMs: orgWatchdogCfg.interval_minutes * 60_000 }
          : {}),
      },
      anomaly: { enabled: Boolean(options.anomalyEnabled), windowSeconds: 120 },
      auditScheduler: { enabled: true, scheduledHour: 2 },
      gateway: {
        port: options.gatewayPort ?? 4330,
        listening: gatewayListening,
        servingTargetsCount: orgId
          ? gateway.listRoutes().filter((r) => r.orgId === orgId).length
          : gateway.listRoutes().length,
      },
      sandbox: { enabled: Boolean(options.sandbox) },
      notifications: { inApp: true, slackConfigured: slackChannel !== null },
    };
  };

  const triggerWatchdogPoll = async (
    ctx: RequestContext,
    pollOpts?: { trigger?: WatchdogPollTrigger; targetIds?: string[] },
  ): Promise<WatchdogTickResult> => {
    const tick = await osvWatchdogJob.tickForOrg(ctx.orgId, {
      trigger: pollOpts?.trigger ?? 'manual',
      ...(pollOpts?.targetIds ? { targetIds: pollOpts.targetIds } : {}),
    });
    await audits.append(ctx, {
      action: 'security:watchdog:poll',
      targetType: 'security_watchdog',
      targetId: pollOpts?.targetIds?.join(',') || 'osv',
      outcome: 'success',
      evidence: { ...tick },
    });
    return tick;
  };

  const targetOnboardingForWatchdog = new TargetOnboardingService({
    targetsRepo: securityTargetsRepo,
    orgRepo: organizations,
    audits,
    clock,
    targetsRoot,
    worktreesRoot,
    vaultCrypto,
    gateway,
    targetImageBuilder,
    fleetGraphService,
    githubIntegration: githubIntegrationService,
  });
  const syncOrgTargetsGit = async (ctx: RequestContext): Promise<void> => {
    const orgTargets = await securityTargetsRepo.listByOrg(ctx.orgId);
    for (const target of orgTargets) {
      if (readManagedSource(targetsRoot, target.targetId) !== 'git_clone') continue;
      await targetOnboardingForWatchdog.resync(ctx, target.targetId, { pullRemote: true }).catch(() => undefined);
    }
  };

  const threatWatchdog = createThreatWatchdogService({
    repo: watchdogRepo,
    targets: securityTargetsRepo,
    incidents: incidentService,
    pipeline: incidentPipeline,
    workers: workerService,
    audits,
    clock,
    targetsRoot,
    worktreesRoot,
    vaultCrypto,
    collectOrgSecrets,
    syncOrgTargetsGit,
    triggerOsvPoll: triggerWatchdogPoll,
    resolveTargetContext,
    startFocusedRun: (ctx, input) =>
      auditRunsService.start(ctx, { targetId: input.targetId, auditScope: 'full_service' }, { trigger: 'watchdog', focus: input.focus }),
    log: (line) => process.emitWarning(line, { type: 'AntflowBackgroundJob', code: 'auto-watchdog' }),
  });
  threatWatchdog.start();

  const notificationDispatcher = createNotificationDispatcher({
    dbClient, channels: slackChannel ? [createInAppChannel(), slackChannel] : [createInAppChannel()], incidents: incidentService, audits, clock,
  });
  const outboxDispatcher = createOutboxDispatcherJob(notificationDispatcher);
  outboxDispatcher.start();
  const guards = createAuthGuard(authService);
  const members = createMembersService({ authRepo, auditRepo: audits, passwordHasher, tokenGenerator, clock });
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
      auth: authRepo,
      githubIntegration: githubIntegrationRepo,
      llmProviders: llmProvidersRepo,
      incidents: incidentsRepo,
      securityTargets: securityTargetsRepo,
      securityAdvisories: securityAdvisoriesRepo,
      policies: policyRepo,
      anomalyClusters,
      judgeEvidence,
      campaignAgentRuns,
    },
    services: {
      auth: authService,
      members,
      oauthProviders,
      workers: workerService,
      githubIntegration: githubIntegrationService,
      llmProvider: llmProviderService,
      incidents: incidentService,
      intel: intelService,
      auditRuns: auditRunsService,
      findingFeedback,
      suppressions,
      playbookVersions,
      activationRequests,
      businessInvariants,
      campaignViews,
      campaignSteering,
      rulesOfEngagement,
      skillImprovement,
      missedBugs,
      vex,
      systems,
      advisoryChain,
      notifications,
      policies,
      githubPublisher,
      costRecorder,
      containment,
      rollouts,
      metrics,
      trafficMonitor,
      telemetry,
      fleetGraph: fleetGraphService,
      runtimeStatus,
      triggerWatchdogPoll,
      threatWatchdog,
    },
    guards,
    gateway,
    setGatewayListening,
    targetImageBuilder,
    campaignDeps,
    deployment: options.deployment ?? null,
    targetsRoot,
    worktreesRoot,
    jobs: { queue: jobQueue, incidentPipeline, outboxDispatcher, prStatusPoller, containmentJob, rolloutTicker },
    close: async () => {
      gatewayListening = false;
      await Promise.all([outboxDispatcher.stop(), prStatusPoller.stop(), containmentJob.stop(), rolloutTicker.stop(), anomalyJob?.stop(), osvWatchdogJob.stop(), auditScheduler.stop(), threatWatchdog.stop()]);
      await skillImprovement.idle();
      await gateway.stop();
      await options.deployment?.stopAll().catch(() => undefined);
      dbClient.close();
    },
  };
}
