import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import type { IncidentPipeline } from '../../../workflow/pipeline/incidentPipeline';
import type { IncidentService } from '../../../workflow/incident/incidents.service';
import type { IncidentsRepository } from '../../../workflow/incident/incidents.repository';
import type { SecurityTargetsRepository } from '../../../platform/targets/targets.repository';
import type { OrganizationRepository } from '../../../platform/auth/organization.repository';
import type { AuditRepository } from '../../../core/auditRepository';
import type { IntelService } from '../../../workflow/signals/intel/intel.service';
import type { Clock, VaultCrypto } from '../../../core/security';
import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { TargetSandboxImageBuilder } from '../../../engine/sandbox/targetImageBuilder';
import type { GatewayControl } from '../../../shield/gateway/gatewayControl';
import type { NotificationOutbox } from '../../../platform/notifications/notifications.outbox';
import type { PoliciesService } from '../../../platform/policies/policies.service';
import type { GitHubPublisher } from '../../../integrations/github/githubPublisher';
import type { CostRecorder } from '../../../integrations/llm/costRecorder';
import type { ContainmentService } from '../../../shield/containment/containment.service';
import type { RolloutController } from '../../../shield/rollouts/rolloutController';
import type { IncidentMetricsService } from '../../../workflow/incident/incidentMetrics';
import type { TrafficMonitor } from '../../../workflow/signals/runtime/trafficMonitor';
import type { TelemetryService } from '../../../workflow/signals/runtime/telemetry.service';
import type { AnomalyClustersRepository } from '../../../workflow/signals/runtime/anomalyClusters.repository';
import type { AnomalyRetriager } from '../../../workflow/signals/runtime/anomaly.job';
import type { AuditService } from '../../../workflow/signals/audit/audits.service';
import type { FleetGraphService } from '../../../platform/fleet/fleetGraph.service';
import type { RuntimeStatusSnapshot } from '../../../container';
import type { RequestContext } from '../../../core/context';
import type { OsvClient } from '../../../workflow/signals/intel/osvClient';
import type {
  createOsvWatchdogJob,
  WatchdogTickResult,
} from '../../../workflow/signals/intel/osvWatchdog.job';
import type {
  WatchdogPollTrigger,
  WatchdogRepository,
} from '../../../workflow/signals/intel/watchdogConfig.repository';
import type { FleetCoordinationService } from '../../../platform/fleet/fleetCoordination.service';
import type { GitHubIntegrationService } from '../../../integrations/github/githubIntegration.service';
import type {
  GitExecFn,
  TargetOnboardingService,
} from '../../../platform/targets/targetOnboarding.service';
import type { EnvironmentBuilderService } from '../../../workforce/roles/environment/environmentBuilder';
import type { FindingFeedbackService } from '../../../workflow/incident/findingFeedback.service';
import type { BusinessInvariantsService } from '../../../workflow/campaign/businessInvariants.service';
import type { CampaignViewService } from '../../../workflow/campaign/campaignView.service';
import type { SkillImprovementService } from '../../../workflow/campaign/skillImprovement.service';
import type { MissedBugsService } from '../../../workflow/campaign/missedBugs.service';
import type { VexService } from '../../../workflow/campaign/vex.service';
import type { SystemsService } from '../../../platform/systems/systems.service';

export interface SecurityRoutesOptions {
  policies: PoliciesService;
  githubPublisher: GitHubPublisher;
  githubIntegration?: Pick<GitHubIntegrationService, 'resolveRepoAccessToken'>;
  containment: ContainmentService;
  rollouts: RolloutController;
  metrics: IncidentMetricsService;
  trafficMonitor: TrafficMonitor;
  telemetry?: TelemetryService;
  anomalyClusters?: AnomalyClustersRepository;
  reTriageAnomalyCluster?: AnomalyRetriager;
  runtimeStatus?: (orgId?: string) => RuntimeStatusSnapshot;
  triggerWatchdogPoll?: (
    ctx: RequestContext,
    opts?: { trigger?: WatchdogPollTrigger; targetIds?: string[] },
  ) => Promise<WatchdogTickResult>;
  threatWatchdog?: import('../../../workflow/signals/intel/threatWatchdog.service').ThreatWatchdogService;
  watchdogRepo?: WatchdogRepository;
  osvClient?: Pick<OsvClient, 'queryBatch' | 'getVuln'>;
  osvWatchdogJob?: ReturnType<typeof createOsvWatchdogJob>;
  costRecorder?: CostRecorder;
  fleetGraphService?: FleetGraphService;
  fleetCoordinationService?: FleetCoordinationService;
  targetOnboardingService?: TargetOnboardingService;
  environmentBuilder?: EnvironmentBuilderService;
  gitExecImpl?: GitExecFn;
  requireRoles: (...roles: string[]) => preHandlerHookHandler;
  notifications: NotificationOutbox;
  incidents: IncidentService;
  incidentsRepo: IncidentsRepository;
  targetsRepo: SecurityTargetsRepository;
  orgRepo: OrganizationRepository;
  audits: AuditRepository;
  intel: IntelService;
  /** Flow B: on-demand code audits (Recon -> one incident per hypothesis). */
  auditRuns: AuditService;
  findingFeedback?: FindingFeedbackService;
  businessInvariants?: BusinessInvariantsService;
  campaignViews?: CampaignViewService;
  campaignSteering?: import('../../../workflow/campaign/campaignSteering.service').CampaignSteeringService;
  rulesOfEngagement?: import('../../../platform/targets/rulesOfEngagement.service').RulesOfEngagementService;
  /** Model, effort ceiling and kill switch per team / agent (agents-not-workers §3.4). */
  agentSettings?: import('../../../platform/agents/agentSettings.service').AgentSettingsService;
  skillImprovement?: SkillImprovementService;
  playbookVersions?: import('../../../workflow/campaign/playbookVersions.service').PlaybookVersionService;
  suppressions?: import('../../../workflow/campaign/suppression').SuppressionService;
  activationRequests?: import('../../../platform/governance/activationRequests').ActivationRequestService;
  missedBugs?: MissedBugsService;
  vex?: VexService;
  systems?: SystemsService;
  pipeline: IncidentPipeline;
  clock: Clock;
  vaultCrypto?: VaultCrypto;
  gateway?: GatewayControl;
  targetImageBuilder?: TargetSandboxImageBuilder;
  targetsRoot: string;
  worktreesRoot?: string;
  authenticate: preHandlerHookHandler;
}

/**
 * Design §10.1: roles that may steer campaigns and edit engineer-owned settings (scope, invariants,
 * hints, proposals). Neither can approve a merge; activation additionally needs a second person.
 */
export const ENGINEER_ROLES = ['org_admin', 'security_engineer'] as const;

export type SecurityRouteRegistrar = (app: FastifyInstance, options: SecurityRoutesOptions) => void;

export const targetIdParamsSchema = z.object({ id: z.string().trim().min(1).max(120) });
export const incidentIdParamsSchema = z.object({ id: z.string().trim().min(1).max(120) });

// Model-written exploit scenarios are stored verbatim for replay fidelity; anything leaving the
// API goes through the redactor so a secret echoed into a scenario never reaches the renderer.
export const responseRedactor = createSecretRedactor();

export interface SharedWatchdogRuntime {
  watchdogRepo: WatchdogRepository;
  osvClient: Pick<OsvClient, 'queryBatch' | 'getVuln'>;
  osvWatchdogJob: ReturnType<typeof createOsvWatchdogJob>;
}

const sharedWatchdogRuntimes = new WeakMap<object, SharedWatchdogRuntime>();

export function registerSharedWatchdogRuntime(
  targetsRepo: object,
  runtime: SharedWatchdogRuntime,
): void {
  sharedWatchdogRuntimes.set(targetsRepo, runtime);
}

export function getSharedWatchdogRuntime(
  targetsRepo: object | undefined,
): SharedWatchdogRuntime | undefined {
  return targetsRepo ? sharedWatchdogRuntimes.get(targetsRepo) : undefined;
}

export function toCtx(request: { authContext?: { orgId: string; actorId: string; correlationId: string } }) {
  const auth = request.authContext!;
  return { orgId: auth.orgId, actorId: auth.actorId, correlationId: auth.correlationId };
}
