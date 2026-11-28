import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import type { IncidentPipeline } from '../../../incidents/pipeline/incidentPipeline';
import type { IncidentService } from '../../../incidents/incidents.service';
import type { IncidentsRepository } from '../../../incidents/incidents.repository';
import type { SecurityTargetsRepository } from '../../../targets/targets.repository';
import type { OrganizationRepository } from '../../../auth/organization.repository';
import type { AuditRepository } from '../../../core/audit/auditRepository';
import type { IntelService } from '../../../intel/intel.service';
import type { Clock, VaultCrypto } from '../../../core/security';
import { createSecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { TargetSandboxImageBuilder } from '../../../engine/runtime/targetImageBuilder';
import type { GatewayControl } from '../../../gateway/gatewayControl';
import type { NotificationOutbox } from '../../../notifications/notifications.outbox';
import type { PoliciesService } from '../../../policies/policies.service';
import type { GitHubPublisher } from '../../../integrations/github/githubPublisher';
import type { BadPatchBenchService } from '../../../engine/bench/badPatchBench.service';
import type { CostRecorder } from '../../../integrations/llm/costRecorder';
import type { ContainmentService } from '../../../containment/containment.service';
import type { RolloutController } from '../../../rollouts/rolloutController';
import type { IncidentMetricsService } from '../../../incidents/incidentMetrics';
import type { TrafficMonitor } from '../../../monitoring/trafficMonitor';
import type { TelemetryService } from '../../../monitoring/telemetry.service';
import type { AnomalyClustersRepository } from '../../../monitoring/anomalyClusters.repository';
import type { AnomalyRetriager } from '../../../monitoring/anomaly.job';
import type { CanaryScenarioService } from '../../../engine/bench/canaryScenario.service';
import type { AuditService } from '../../../audits/audits.service';
import type { FleetGraphService } from '../../../engine/code-graph/fleetGraph.service';
import type { RuntimeStatusSnapshot } from '../../../container';
import type { RequestContext } from '../../../core/context';
import type { WatchdogTickResult } from '../../../intel/osvWatchdog.job';
import type { FleetCoordinationService } from '../../../fleet/fleetCoordination.service';
import type { GitHubIntegrationService } from '../../../integrations/github/githubIntegration.service';
import type { TargetOnboardingService } from '../../../targets/targetOnboarding.service';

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
  triggerWatchdogPoll?: (ctx: RequestContext) => Promise<WatchdogTickResult>;
  threatWatchdog?: import('../../../intel/threatWatchdog.service').ThreatWatchdogService;
  /** Null unless ANTFLOW_DEMO is on; the demo route then answers 404. */
  canaryScenarios: CanaryScenarioService | null;
  bench: BadPatchBenchService;
  costRecorder?: CostRecorder;
  fleetGraphService?: FleetGraphService;
  fleetCoordinationService?: FleetCoordinationService;
  targetOnboardingService?: TargetOnboardingService;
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
  pipeline: IncidentPipeline;
  clock: Clock;
  vaultCrypto?: VaultCrypto;
  gateway?: GatewayControl;
  targetImageBuilder?: TargetSandboxImageBuilder;
  fixturesRoot: string;
  worktreesRoot?: string;
  authenticate: preHandlerHookHandler;
}

export type SecurityRouteRegistrar = (app: FastifyInstance, options: SecurityRoutesOptions) => void;

export const targetIdParamsSchema = z.object({ id: z.string().trim().min(1).max(120) });
export const incidentIdParamsSchema = z.object({ id: z.string().trim().min(1).max(120) });

// Model-written exploit scenarios are stored verbatim for replay fidelity; anything leaving the
// API goes through the redactor so a secret echoed into a scenario never reaches the renderer.
export const responseRedactor = createSecretRedactor();

export function toCtx(request: { authContext?: { orgId: string; actorId: string; correlationId: string } }) {
  const auth = request.authContext!;
  return { orgId: auth.orgId, actorId: auth.actorId, correlationId: auth.correlationId };
}
