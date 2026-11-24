import { execFile } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { promisify } from 'node:util';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import type { Clock } from '../../core/security';
import type { AuditRepository } from '../../repositories/auditRepository';
import type { RequestContext } from '../../repositories/types';
import type { GatewayControl } from '../../gateway/gatewayControl';
import type { DeploymentPort, DeploymentTarget, Upstream } from '../deployment/deploymentPort';
import type { IncidentService, NotificationOutboxWriter } from '../incidents/incidents.service';
import type { IncidentsRepository } from '../incidents/incidents.repository';
import type { SecurityTargetsRepository } from '../incidents/securityTargets.repository';
import type { WorktreeResolver } from '../integrations/github/githubPublisherPort';
import { safeGitArgs } from '../integrations/github/githubPublisherPort';
import type { PoliciesRepository } from '../policies/policies.repository';
import type { NotificationEventKind, Rollout, RolloutStatus, VariantMetrics, VariantScenario } from '../security-engine/contracts/incident';
import type { TargetManifest } from '../security-engine/contracts/types';
import { resolveContainedPath } from '../security-engine/guardrails/pathContainment';
import { buildSafeChildEnv } from '../security-engine/guardrails/secretRedactor';
import { loadPublicVariants } from '../security-engine/variants';
import { assertSpecMatchesFrozenOracle } from '../security-engine/workforce/arbiter';
import { evaluateStep, hardSignalViolation, statisticalViolation, type HardSignals } from './rolloutEvaluator';
import { assertRolloutAllowed } from './rolloutGuard';
import { createGatewayProbeClient, type ProbeClient } from './rolloutProbes';
import type { RolloutsRepository } from './rollouts.repository';
import { ACTIVE_ROLLOUT_STATUSES, assertRolloutTransition } from './rollouts.stateMachine';

const execFileAsync = promisify(execFile);

/** Exploit replay + invariant probes run at most this often; health runs every tick. */
const PROBE_INTERVAL_MS = 5000;
/** Consecutive failed health checks that count as the hard "health failed" signal. */
const HEALTH_FAILURES_TO_ROLLBACK = 2;
/** Spec §3.8: candidate vs stable in the SAME sliding window (~10s), evaluated continuously. */
const COMPARE_WINDOW_S = 10;
/** Warn once this long before the confirm window closes. */
const CONFIRM_EXPIRING_WARN_MS = 2 * 60_000;
export const ROLLOUT_CONTROLLER_ACTOR = 'system:rollout-controller';

export interface RolloutHooks {
  /** Last canary step passed: R6 opens the Draft PR for the provisional fix. */
  onPromoted?(ctx: RequestContext, rollout: Rollout): Promise<void>;
  /** Rolled back / expired / aborted (containment untouched). */
  onRolledBack?(ctx: RequestContext, rollout: Rollout, previousStatus: RolloutStatus): Promise<void>;
}

export interface RolloutControllerDeps {
  repo: RolloutsRepository;
  incidents: IncidentService;
  incidentsRepo: Pick<IncidentsRepository, 'getLatestTrustReportByFinding'>;
  targets: SecurityTargetsRepository;
  policies: PoliciesRepository;
  audits: AuditRepository;
  clock: Clock;
  gateway: GatewayControl;
  /** null when Docker deployment is unavailable (tests): level 2 is then impossible. */
  deployment: DeploymentPort | null;
  worktreeResolver: WorktreeResolver;
  fixturesRoot: string;
  /** Base URL of the Shield Gateway server, e.g. http://127.0.0.1:4330 */
  gatewayBaseUrl: string;
  outbox?: NotificationOutboxWriter;
  /** Overridable for tests; defaults to probing through the gateway with a rollout probe token. */
  probeClientFor?: (rollout: Rollout) => ProbeClient;
  hooks?: RolloutHooks;
}

interface Runtime {
  stepStartedMs: number;
  lastProbeMs: number;
  invariantsPassed: boolean | null;
  exploitReplayBlocked: boolean | null;
  healthFailures: number;
  /** Last stable window with traffic: the baseline once the candidate takes 100%. */
  stableBaseline: VariantMetrics | null;
  expiringNotified: boolean;
}

interface ReplayKit {
  manifest: TargetManifest;
  scenarios: VariantScenario[];
  oracle: ReturnType<typeof assertSpecMatchesFrozenOracle>;
}

function systemCtx(orgId: string, rolloutId: string): RequestContext {
  return { orgId, actorId: ROLLOUT_CONTROLLER_ACTOR, correlationId: `rollout:${rolloutId}` };
}

export function createRolloutController(deps: RolloutControllerDeps) {
  const { repo, incidents, targets, policies, audits, clock, gateway } = deps;
  const runtime = new Map<string, Runtime>();
  const kits = new Map<string, ReplayKit>();
  const ticking = new Set<string>();

  const probeClientFor = deps.probeClientFor ?? ((rollout: Rollout) => createGatewayProbeClient({
    baseUrl: `${deps.gatewayBaseUrl.replace(/\/$/, '')}/t/${encodeURIComponent(rollout.orgId)}/${encodeURIComponent(rollout.targetId)}`,
    token: () => gateway.issueProbeToken(rollout.id),
  }));

  async function loadManifest(orgId: string, targetId: string): Promise<TargetManifest> {
    const target = await targets.getByTargetId(orgId, targetId);
    if (!target) throw new NotFoundError(`Target ${targetId} not found`);
    return target.manifest;
  }

  function deploymentTarget(orgId: string, manifest: TargetManifest): DeploymentTarget {
    if (!manifest.deployment) throw new ValidationError(`Target ${manifest.targetId} has no deployment block`);
    const repoRoot = resolveContainedPath(deps.fixturesRoot, manifest.targetId, { mustExist: true, allowRoot: false });
    return { orgId, targetId: manifest.targetId, repoRoot, deployment: manifest.deployment };
  }

  /** Exploit (all winning rounds for the finding) + public variants + the frozen oracle. */
  async function replayKit(rollout: Rollout): Promise<ReplayKit> {
    const cached = kits.get(rollout.id);
    if (cached) return cached;
    const ctx = systemCtx(rollout.orgId, rollout.id);
    const { incident, findings } = await incidents.get(ctx, rollout.incidentId);
    const finding = findings.find((f) => f.id === rollout.findingId);
    if (!finding) throw new NotFoundError('Finding not found in incident');
    const frozen = finding.oracle ?? (incident.detail.oracles ?? []).find((o) => o.findingId === finding.id);
    if (!frozen) throw new ValidationError('Finding has no frozen impact oracle to replay against');
    const oracle = assertSpecMatchesFrozenOracle(frozen, JSON.parse(frozen.script) as unknown);
    const exploits = (incident.detail.winningExploits ?? []).filter((w) => w.findingId === finding.id).map((w) => w.exploit);
    if (exploits.length === 0) throw new ValidationError('No confirmed exploit recorded for the finding');
    const kit: ReplayKit = {
      manifest: await loadManifest(rollout.orgId, rollout.targetId),
      scenarios: [...exploits, ...loadPublicVariants(finding.vulnClass)],
      oracle,
    };
    kits.set(rollout.id, kit);
    return kit;
  }

  async function notify(ctx: RequestContext, rollout: Rollout, eventKind: NotificationEventKind, summary: string) {
    if (!deps.outbox) return;
    try {
      const { incident } = await incidents.get(ctx, rollout.incidentId);
      await deps.outbox.enqueue(ctx, {
        incidentId: rollout.incidentId, targetId: rollout.targetId, eventKind,
        severity: incident.severity ?? 'HIGH', title: incident.title, summary: summary.slice(0, 1000),
      });
    } catch {
      // Notifications are best effort; the rollout state is already persisted.
    }
  }

  /** Best-effort incident/finding transitions: a human may already have moved the incident on. */
  async function moveIncident(ctx: RequestContext, rollout: Rollout, incidentTo: 'rolling_out' | 'provisional_fix' | 'contained_remediating' | 'awaiting_approval', findingTo: 'rolling_out' | 'provisional' | 'reverted', reason: string) {
    try { await incidents.transitionFinding(ctx, rollout.incidentId, rollout.findingId, findingTo, { reason }); } catch { /* see above */ }
    try { await incidents.transition(ctx, rollout.incidentId, incidentTo, { reason }); } catch { /* see above */ }
  }

  function currentUpstreams(rollout: Rollout): { stable: Upstream | null; candidate: Upstream | null } {
    return deps.deployment?.current({ orgId: rollout.orgId, targetId: rollout.targetId }) ?? { stable: null, candidate: null };
  }

  async function beginStep(rollout: Rollout, stepIndex: number): Promise<Rollout> {
    const weight = rollout.canary.steps[stepIndex];
    if (weight === undefined) throw new ValidationError(`Canary has no step ${stepIndex}`);
    const nowIso = clock.now().toISOString();
    await repo.startStep(rollout.orgId, rollout.id, stepIndex, weight, nowIso);
    const updated = await repo.update(rollout.orgId, rollout.id, ['canary'], { currentStep: stepIndex, nowIso });
    if (!updated) throw new ConflictError('Rollout is no longer in canary');
    gateway.setWeight(rollout.orgId, rollout.targetId, weight);
    const rt = runtime.get(rollout.id);
    if (rt) {
      rt.stepStartedMs = clock.now().getTime();
      // Force fresh hard-signal probes at the new weight.
      rt.lastProbeMs = 0;
    }
    return updated;
  }

  /**
   * Rollback = shift traffic first (one in-memory write), persist after. Never lifts containment.
   * `terminal` picks the end state: rolled_back (violation/manual), expired (confirm window), aborted.
   */
  async function rollback(
    ctx: RequestContext,
    rolloutId: string,
    reason: string,
    options: { detectedAtMs?: number; terminal?: Extract<RolloutStatus, 'rolled_back' | 'expired' | 'aborted'> } = {},
  ): Promise<Rollout> {
    const detectedAtMs = options.detectedAtMs ?? performance.now();
    const terminal = options.terminal ?? 'rolled_back';
    const rollout = await repo.findById(ctx.orgId, rolloutId);
    if (!rollout) throw new NotFoundError(`Rollout ${rolloutId} not found`);
    if (!ACTIVE_ROLLOUT_STATUSES.has(rollout.status)) throw new ConflictError(`Rollout is already ${rollout.status}`);
    assertRolloutTransition(rollout.status, terminal);

    try { gateway.setWeight(rollout.orgId, rollout.targetId, 0); } catch { /* No route: no candidate traffic. */ }
    const rollbackLatencyMs = Math.max(0, Math.round(performance.now() - detectedAtMs));
    let candidateRequests = 0;
    try { candidateRequests = gateway.countSince(rollout.orgId, rollout.targetId, 'candidate', Date.parse(rollout.startedAt)); } catch { /* idem */ }

    const nowIso = clock.now().toISOString();
    const ended = await repo.update(ctx.orgId, rolloutId, [rollout.status], {
      status: terminal, rollbackReason: reason.slice(0, 500), rollbackLatencyMs,
      candidateRequestsBeforeRollback: candidateRequests, endedAt: nowIso, nowIso,
    });
    if (!ended) throw new ConflictError('Rollout changed state concurrently; retry');
    if (rollout.currentStep !== null && rollout.status === 'canary') {
      const step = rollout.steps.find((s) => s.index === rollout.currentStep);
      if (step && step.verdict === 'pending') {
        await repo.updateStep(ctx.orgId, rolloutId, step.index, { ...step, verdict: 'violation', violation: reason.slice(0, 500), endedAt: nowIso });
      }
    }
    runtime.delete(rolloutId);
    kits.delete(rolloutId);

    // Back to stable only; the candidate container stops. Containment rules are untouched.
    const { stable } = currentUpstreams(rollout);
    try {
      if (stable) {
        const manifest = await loadManifest(rollout.orgId, rollout.targetId);
        gateway.setUpstreams(rollout.orgId, rollout.targetId, { stable: stable.url, candidate: null, businessRoutes: manifest.deployment?.businessRoutes });
      }
    } catch { /* Traffic weight is already 0. */ }
    await deps.deployment?.stopCandidate({ orgId: rollout.orgId, targetId: rollout.targetId }).catch(() => undefined);

    const afterPromotion = rollout.status === 'promoted_provisional';
    if (afterPromotion) {
      await moveIncident(ctx, rollout, 'awaiting_approval', 'reverted', `Provisional fix reverted: ${reason}`);
    } else {
      await moveIncident(ctx, rollout, 'contained_remediating', 'reverted', `Canary rolled back: ${reason}`);
    }
    await incidents.emitEvent(ctx, rollout.incidentId, 'ROLLOUT_ROLLED_BACK', {
      rolloutId, findingId: rollout.findingId, status: terminal, reason, rollbackLatencyMs,
      candidateRequestsBeforeRollback: candidateRequests, step: rollout.currentStep,
    });
    if (afterPromotion) {
      await incidents.emitEvent(ctx, rollout.incidentId, 'PROVISIONAL_FIX_REVERTED', { rolloutId, findingId: rollout.findingId, reason });
    }
    await audits.append(ctx, {
      action: `rollout.${terminal}`, targetType: 'rollout', targetId: rolloutId, outcome: 'success',
      evidence: { incidentId: rollout.incidentId, findingId: rollout.findingId, reason, rollbackLatencyMs, candidateRequestsBeforeRollback: candidateRequests, previousStatus: rollout.status },
    });
    await notify(ctx, rollout, afterPromotion ? 'provisional_fix_reverted' : 'rollout_rolled_back',
      `${afterPromotion ? 'Provisional fix reverted' : 'Canary rolled back'} in ${rollbackLatencyMs}ms: ${reason}. Containment stays active.`);
    await deps.hooks?.onRolledBack?.(ctx, ended, rollout.status).catch(() => undefined);
    return ended;
  }

  async function promote(ctx: RequestContext, rollout: Rollout): Promise<Rollout> {
    const now = clock.now();
    const policy = await policies.findActiveForTarget(rollout.orgId, rollout.targetId, now.toISOString());
    const confirmWindowMinutes = policy?.confirmWindowMinutes ?? 10;
    const promoted = await repo.update(rollout.orgId, rollout.id, ['canary'], {
      status: assertRolloutTransition(rollout.status, 'promoted_provisional'),
      promotedAt: now.toISOString(),
      confirmDeadline: new Date(now.getTime() + confirmWindowMinutes * 60_000).toISOString(),
      nowIso: now.toISOString(),
    });
    if (!promoted) throw new ConflictError('Rollout is no longer in canary');
    await moveIncident(ctx, promoted, 'provisional_fix', 'provisional', 'Canary passed every step; fix runs provisionally until a human merges the PR');
    await incidents.emitEvent(ctx, rollout.incidentId, 'PROVISIONAL_FIX_ACTIVE', {
      rolloutId: rollout.id, findingId: rollout.findingId, confirmDeadline: promoted.confirmDeadline,
    });
    await audits.append(ctx, {
      action: 'rollout.promoted', targetType: 'rollout', targetId: rollout.id, outcome: 'success',
      evidence: { incidentId: rollout.incidentId, findingId: rollout.findingId, confirmDeadline: promoted.confirmDeadline },
    });
    await notify(ctx, promoted, 'provisional_fix_active', `Provisional fix serves 100% of traffic until ${promoted.confirmDeadline}; merge the Draft PR to confirm it.`);
    await deps.hooks?.onPromoted?.(ctx, promoted).catch(() => undefined);
    return promoted;
  }

  async function measureHardSignals(rollout: Rollout, rt: Runtime, kit: ReplayKit): Promise<HardSignals> {
    const client = probeClientFor(rollout);
    const healthPath = kit.manifest.deployment?.healthPath ?? '/';
    rt.healthFailures = (await client.health(healthPath)) ? 0 : rt.healthFailures + 1;
    const now = clock.now().getTime();
    if (now - rt.lastProbeMs >= PROBE_INTERVAL_MS) {
      rt.lastProbeMs = now;
      rt.invariantsPassed = await client.invariants(kit.manifest.invariantProbes);
      rt.exploitReplayBlocked = await client.exploitBlocked(kit.scenarios, kit.oracle);
    }
    return {
      healthOk: rt.healthFailures < HEALTH_FAILURES_TO_ROLLBACK,
      invariantsPassed: rt.invariantsPassed,
      exploitReplayBlocked: rt.exploitReplayBlocked,
    };
  }

  function runtimeFor(rollout: Rollout): Runtime {
    let rt = runtime.get(rollout.id);
    if (!rt) {
      const step = rollout.steps.find((s) => s.index === rollout.currentStep);
      rt = {
        stepStartedMs: step ? Date.parse(step.startedAt) : clock.now().getTime(),
        lastProbeMs: 0, invariantsPassed: null, exploitReplayBlocked: null, healthFailures: 0, stableBaseline: null, expiringNotified: false,
      };
      runtime.set(rollout.id, rt);
    }
    return rt;
  }

  /** One evaluation of an active rollout; never runs concurrently for the same rollout. */
  async function tickRollout(rollout: Rollout): Promise<void> {
    if (ticking.has(rollout.id)) return;
    ticking.add(rollout.id);
    const ctx = systemCtx(rollout.orgId, rollout.id);
    try {
      if (rollout.status !== 'canary' && rollout.status !== 'promoted_provisional') return;
      const now = clock.now();
      if (rollout.status === 'promoted_provisional' && rollout.confirmDeadline && now.getTime() >= Date.parse(rollout.confirmDeadline)) {
        await rollback(ctx, rollout.id, 'confirm_window_expired: no human merged the Draft PR in time', { terminal: 'expired' });
        return;
      }
      const policy = await policies.findActiveForTarget(rollout.orgId, rollout.targetId, now.toISOString());
      if (!policy?.level2Enabled) {
        await rollback(ctx, rollout.id, 'autonomy policy revoked, expired or level 2 disabled');
        return;
      }

      const rt = runtimeFor(rollout);
      const kit = await replayKit(rollout);
      const hard = await measureHardSignals(rollout, rt, kit);
      const detectedAtMs = performance.now();
      const cfg = rollout.canary;

      if (rollout.status === 'promoted_provisional') {
        if (!rt.expiringNotified && rollout.confirmDeadline && Date.parse(rollout.confirmDeadline) - now.getTime() <= CONFIRM_EXPIRING_WARN_MS) {
          rt.expiringNotified = true;
          await notify(ctx, rollout, 'confirm_window_expiring', `Provisional fix is reverted at ${rollout.confirmDeadline} unless its Draft PR is merged.`);
        }
        // Keep watching at 100% with the last step's thresholds over a hold-sized window.
        const candidate = gateway.getWindow(rollout.orgId, rollout.targetId, 'candidate', cfg.holdSeconds);
        const baseline = rt.stableBaseline ?? candidate;
        const violation = hardSignalViolation(hard)
          ?? (candidate.requests >= cfg.minRequestsPerStep ? statisticalViolation(baseline, candidate, cfg.thresholds) : null);
        if (violation) await rollback(ctx, rollout.id, violation, { detectedAtMs });
        return;
      }

      const stepIndex = rollout.currentStep ?? 0;
      const weight = cfg.steps[stepIndex] ?? 100;
      const elapsedS = (now.getTime() - rt.stepStartedMs) / 1000;
      // Sample size counts the whole step; thresholds compare both variants over the same ~10s.
      const windowS = Math.max(1, Math.min(COMPARE_WINDOW_S, Math.ceil(elapsedS)));
      const stepRequests = gateway.getWindow(rollout.orgId, rollout.targetId, 'candidate', Math.max(1, Math.ceil(elapsedS))).requests;
      const candidate = { ...gateway.getWindow(rollout.orgId, rollout.targetId, 'candidate', windowS), requests: stepRequests };
      let stable = gateway.getWindow(rollout.orgId, rollout.targetId, 'stable', windowS);
      if (stable.requests > 0) rt.stableBaseline = stable;
      // At 100% stable sees no traffic: compare against the last stable window that had some.
      else stable = rt.stableBaseline ?? candidate;

      const decision = evaluateStep({
        stable, candidate, hardSignals: hard, thresholds: cfg.thresholds,
        minRequests: cfg.minRequestsPerStep, elapsedS, holdS: cfg.holdSeconds, maxStepS: cfg.maxStepSeconds,
      });
      const stepPatch = { stable, candidate, invariantsPassed: hard.invariantsPassed, exploitReplayBlocked: hard.exploitReplayBlocked };

      if (typeof decision === 'object') {
        await rollback(ctx, rollout.id, decision.rollback, { detectedAtMs });
        return;
      }
      if (decision === 'wait') {
        await repo.updateStep(rollout.orgId, rollout.id, stepIndex, { ...stepPatch, verdict: 'pending', violation: null, endedAt: null });
        return;
      }
      // advance: the step needs fresh replay results at its weight before it may pass.
      if (hard.exploitReplayBlocked === null || hard.invariantsPassed === null) return;
      const nowIso = now.toISOString();
      await repo.updateStep(rollout.orgId, rollout.id, stepIndex, { ...stepPatch, verdict: 'pass', violation: null, endedAt: nowIso });
      await incidents.emitEvent(ctx, rollout.incidentId, 'ROLLOUT_STEP_PASSED', {
        rolloutId: rollout.id, step: stepIndex, weightPct: weight, candidate, stable,
      });
      if (stepIndex + 1 < cfg.steps.length) {
        await beginStep(rollout, stepIndex + 1);
      } else {
        await promote(ctx, rollout);
      }
    } catch (error) {
      // A tick that cannot even evaluate (DB, manifest, oracle) fails safe: roll back.
      const fresh = await repo.findById(rollout.orgId, rollout.id).catch(() => null);
      if (fresh && ACTIVE_ROLLOUT_STATUSES.has(fresh.status)) {
        const message = error instanceof Error ? error.message : 'unknown error';
        await rollback(ctx, rollout.id, `controller error: ${message}`.slice(0, 500)).catch(() => undefined);
      }
    } finally {
      ticking.delete(rollout.id);
    }
  }

  async function gitHead(worktreePath: string): Promise<string> {
    const { stdout } = await execFileAsync('git', [...safeGitArgs, 'rev-parse', 'HEAD'], { cwd: worktreePath, env: buildSafeChildEnv(), timeout: 10_000 });
    return stdout.trim();
  }

  const controller = {
    rollback,

    /**
     * Level-2 entry (spec §3.8). Checks the guard, persists the rollout (the DB allows one active
     * rollout per target), deploys stable + candidate and opens the first canary step.
     */
    async start(ctx: RequestContext, input: { incidentId: string; findingId: string }): Promise<Rollout> {
      if (!deps.deployment) throw new ConflictError('No deployment adapter is configured (Docker unavailable)');
      const { incident, findings } = await incidents.get(ctx, input.incidentId);
      const finding = findings.find((f) => f.id === input.findingId);
      if (!finding) throw new NotFoundError('Finding not found in incident');
      if (finding.status !== 'verified') throw new ConflictError(`Finding is ${finding.status}, not verified`);
      if (!finding.branchName) throw new ValidationError('Finding has no fix branch');

      const manifest = await loadManifest(ctx.orgId, incident.targetId);
      const nowIso = clock.now().toISOString();
      const { worktreePath, currentDiffSha256 } = await deps.worktreeResolver.resolve({
        orgId: ctx.orgId, targetId: incident.targetId, incidentId: incident.id, findingId: finding.id, branchName: finding.branchName,
      });
      const trustReport = await deps.incidentsRepo.getLatestTrustReportByFinding(ctx.orgId, finding.id);
      const policy = await policies.findActiveForTarget(ctx.orgId, incident.targetId, nowIso);
      assertRolloutAllowed({
        trustReport, policy, manifest, currentDiffSha256, nowIso,
        activeRollout: await repo.findActiveByTarget(ctx.orgId, incident.targetId),
      });
      if (!policy || !trustReport) throw new ConflictError('Rollout guard invariant broken');
      const commitSha = await gitHead(worktreePath);
      const target = deploymentTarget(ctx.orgId, manifest);

      let rollout = await repo.create(ctx.orgId, {
        incidentId: incident.id, findingId: finding.id, targetId: incident.targetId, policyId: policy.id,
        commitSha, diffSha256: currentDiffSha256, canary: policy.canary, startedBy: ctx.actorId, nowIso,
      });
      await audits.append(ctx, {
        action: 'rollout.started', targetType: 'rollout', targetId: rollout.id, outcome: 'success',
        evidence: { incidentId: incident.id, findingId: finding.id, policyId: policy.id, commitSha, diffSha256: currentDiffSha256, steps: policy.canary.steps },
      });
      await moveIncident(ctx, rollout, 'rolling_out', 'rolling_out', 'Trust Gate verified a level-2 fix; starting canary rollout');
      await incidents.emitEvent(ctx, incident.id, 'ROLLOUT_STARTED', {
        rolloutId: rollout.id, findingId: finding.id, commitSha, diffSha256: currentDiffSha256, steps: policy.canary.steps,
      });
      await notify(ctx, rollout, 'rollout_started', `Canary rollout ${policy.canary.steps.join('/')}% started for commit ${commitSha.slice(0, 12)}`);

      const detectedAtMs = performance.now();
      try {
        rollout = (await repo.update(ctx.orgId, rollout.id, ['pending'], { status: assertRolloutTransition(rollout.status, 'starting'), nowIso })) ?? rollout;
        const stable = await deps.deployment.ensureStable(target);
        const candidate = await deps.deployment.startCandidate(target, worktreePath, commitSha);
        gateway.setUpstreams(ctx.orgId, incident.targetId, {
          stable: stable.url, candidate: { url: candidate.url, rolloutId: rollout.id }, businessRoutes: manifest.deployment?.businessRoutes,
        });
        const canary = await repo.update(ctx.orgId, rollout.id, ['starting'], { status: assertRolloutTransition('starting', 'canary'), nowIso: clock.now().toISOString() });
        if (!canary) throw new ConflictError('Rollout left the starting state');
        runtimeFor(canary);
        return await beginStep(canary, 0);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'unknown error';
        return rollback(ctx, rollout.id, `candidate failed to start: ${message}`.slice(0, 500), { detectedAtMs });
      }
    },

    /** Ticks every active rollout once (all orgs). */
    async tickAll(): Promise<void> {
      const active = await repo.listAllActive();
      await Promise.all(active.map((r) => tickRollout(r)));
    },

    async tick(orgId: string, rolloutId: string): Promise<void> {
      const rollout = await repo.findById(orgId, rolloutId);
      if (rollout) await tickRollout(rollout);
    },

    /** Human stop before promotion: terminal `aborted`, same traffic shift as a rollback. */
    async abort(ctx: RequestContext, rolloutId: string, reason: string): Promise<Rollout> {
      return rollback(ctx, rolloutId, `aborted by ${ctx.actorId}: ${reason}`, { terminal: 'aborted' });
    },

    /**
     * PR merged (R6): the candidate becomes the new stable pointer, no rebuild. Containment is
     * lifted separately by the resolved-incident hook, never here.
     */
    async confirm(ctx: RequestContext, rolloutId: string): Promise<Rollout> {
      const rollout = await repo.findById(ctx.orgId, rolloutId);
      if (!rollout) throw new NotFoundError(`Rollout ${rolloutId} not found`);
      const nowIso = clock.now().toISOString();
      const confirmed = await repo.update(ctx.orgId, rolloutId, ['promoted_provisional'], {
        status: assertRolloutTransition(rollout.status, 'confirmed'), endedAt: nowIso, nowIso,
      });
      if (!confirmed) throw new ConflictError(`Rollout is ${rollout.status}, not promoted_provisional`);
      runtime.delete(rolloutId);
      kits.delete(rolloutId);
      if (deps.deployment) {
        const stable = await deps.deployment.promoteCandidate({ orgId: rollout.orgId, targetId: rollout.targetId }).catch(() => null);
        if (stable) {
          const manifest = await loadManifest(rollout.orgId, rollout.targetId);
          gateway.setUpstreams(rollout.orgId, rollout.targetId, { stable: stable.url, candidate: null, businessRoutes: manifest.deployment?.businessRoutes });
        }
      }
      await incidents.emitEvent(ctx, rollout.incidentId, 'PROVISIONAL_FIX_CONFIRMED', { rolloutId, findingId: rollout.findingId, commitSha: rollout.commitSha });
      await audits.append(ctx, {
        action: 'rollout.confirmed', targetType: 'rollout', targetId: rolloutId, outcome: 'success',
        evidence: { incidentId: rollout.incidentId, findingId: rollout.findingId, commitSha: rollout.commitSha },
      });
      return confirmed;
    },

    /**
     * Puts the target's stable variant behind the gateway (no rollout needed), so traffic can flow
     * before an incident exists. No-op for the upstreams while a rollout holds the route.
     */
    async ensureServing(ctx: RequestContext, targetId: string) {
      if (!deps.deployment) throw new ConflictError('No deployment adapter is configured (Docker unavailable)');
      const manifest = await loadManifest(ctx.orgId, targetId);
      const stable = await deps.deployment.ensureStable(deploymentTarget(ctx.orgId, manifest));
      const status = gateway.status(ctx.orgId, targetId);
      if (!status?.candidate) {
        gateway.setUpstreams(ctx.orgId, targetId, { stable: stable.url, candidate: null, businessRoutes: manifest.deployment?.businessRoutes });
      }
      await audits.append(ctx, {
        action: 'deployment.stable_serving', targetType: 'security_target', targetId, outcome: 'success',
        evidence: { commitSha: stable.commitSha },
      });
      return { targetId, gatewayPath: `/t/${ctx.orgId}/${targetId}`, stableCommitSha: stable.commitSha, route: gateway.status(ctx.orgId, targetId) };
    },

    deploymentStatus(ctx: RequestContext, targetId: string) {
      return { targetId, gatewayPath: `/t/${ctx.orgId}/${targetId}`, route: gateway.status(ctx.orgId, targetId) };
    },

    async get(ctx: RequestContext, rolloutId: string): Promise<Rollout> {
      const rollout = await repo.findById(ctx.orgId, rolloutId);
      if (!rollout) throw new NotFoundError(`Rollout ${rolloutId} not found`);
      return rollout;
    },

    async listForIncident(ctx: RequestContext, incidentId: string): Promise<Rollout[]> {
      await incidents.get(ctx, incidentId);
      return repo.listByIncident(ctx.orgId, incidentId);
    },

    /**
     * Boot: in-memory gateway state and candidate containers are gone, so every rollout that was
     * still active is rolled back (containment, persisted separately, is re-armed on its own).
     */
    async recover(): Promise<number> {
      const active = await repo.listAllActive();
      for (const rollout of active) {
        await rollback(systemCtx(rollout.orgId, rollout.id), rollout.id, 'control plane restarted during rollout')
          .catch(() => undefined);
      }
      return active.length;
    },
  };
  return controller;
}
export type RolloutController = ReturnType<typeof createRolloutController>;
