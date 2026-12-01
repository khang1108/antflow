import { execFile } from 'node:child_process';
import { performance } from 'node:perf_hooks';
import { promisify } from 'node:util';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import type { Clock } from '../../core/security';
import type { AuditRepository } from '../../core/auditRepository';
import type { RequestContext } from '../../core/context';
import type { GatewayControl } from '../gateway/gatewayControl';
import type { DeploymentPort, DeploymentTarget, Upstream } from '../deployment/deploymentPort';
import type { IncidentService, NotificationOutboxWriter } from '../../workflow/incident/incidents.service';
import type { IncidentsRepository } from '../../workflow/incident/incidents.repository';
import type { SecurityTargetsRepository } from '../../platform/targets/targets.repository';
import type { WorktreeResolver } from '../../integrations/github/githubPublisherPort';
import { safeGitArgs } from '../../integrations/github/githubPublisherPort';
import type { PoliciesRepository } from '../../platform/policies/policies.repository';
import type { NotificationEventKind, Rollout, RolloutStatus, VariantMetrics, VariantScenario } from '../../contracts/incident';
import type { TargetManifest } from '../../contracts/types';
import { resolveContainedPath } from '../../engine/guardrails/pathContainment';
import { buildSafeChildEnv } from '../../engine/guardrails/secretRedactor';
import { loadPublicVariants } from '../../workforce/roles/arbiter/variants';
import { assertSpecMatchesFrozenOracle } from '../../workforce/roles/arbiter/arbiter';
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
export const ROLLOUT_CONTROLLER_ACTOR = 'system:rollout-controller';

export interface RolloutHooks {
  /** Every staging canary step passed: the finding is verified again and can be published. */
  onPassed?(ctx: RequestContext, rollout: Rollout): Promise<void>;
  /** Rolled back / aborted (containment untouched). */
  onRolledBack?(ctx: RequestContext, rollout: Rollout): Promise<void>;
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
  /** Staging replica runner; null when Docker is unavailable (tests): no canary is then possible. */
  deployment: DeploymentPort | null;
  worktreeResolver: WorktreeResolver;
  targetsRoot: string;
  /** Base URL of the Shield Gateway in front of the staging replica, e.g. http://127.0.0.1:4330 */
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
    const repoRoot = resolveContainedPath(deps.targetsRoot, manifest.targetId, { mustExist: true, allowRoot: false });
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
    const frozen =
      finding.oracle ??
      (incident.detail.oracles ?? []).find(
        (o) => o.findingId === finding.id || o.findingId === finding.findingKey,
      );
    if (!frozen) throw new ValidationError('Finding has no frozen impact oracle to replay against');
    const oracle = assertSpecMatchesFrozenOracle(frozen, JSON.parse(frozen.script) as unknown);
    const exploits = (incident.detail.winningExploits ?? [])
      .filter((w) => w.findingId === finding.id || w.findingId === finding.findingKey)
      .map((w) => w.exploit);
    if (exploits.length === 0) throw new ValidationError('No confirmed exploit recorded for the finding');
    const kit: ReplayKit = {
      manifest: await loadManifest(rollout.orgId, rollout.targetId),
      scenarios: [...exploits, ...loadPublicVariants(finding.vulnClass, exploits[0])],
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

  /**
   * Best-effort incident/finding transitions (a human may already have moved the incident on).
   * The transition is logged as a generic NODE_* event (never EXPLOIT_CONFIRMED, which the default
   * mapping would pick for contained_remediating); the rollout event carries the details, flat.
   */
  async function moveIncident(
    ctx: RequestContext, rollout: Rollout,
    to: { incident: 'rolling_out' | 'contained_remediating'; finding: 'rolling_out' | 'verified' | 'reverted' },
    reason: string,
    event: { type: 'ROLLOUT_STARTED' | 'ROLLOUT_PASSED' | 'ROLLOUT_ROLLED_BACK'; payload: Record<string, unknown> },
  ) {
    try { await incidents.transitionFinding(ctx, rollout.incidentId, rollout.findingId, to.finding, { reason }); } catch { /* see above */ }
    try {
      await incidents.transition(ctx, rollout.incidentId, to.incident, {
        reason, eventType: to.incident === 'rolling_out' ? 'NODE_STARTED' : 'NODE_COMPLETED', evidence: { stage: 'staging_canary', rolloutId: rollout.id },
      });
    } catch { /* see above */ }
    await incidents.emitEvent(ctx, rollout.incidentId, event.type, event.payload);
  }

  /** Candidate container stops and the staging route goes back to stable only. */
  async function retireCandidate(rollout: Rollout) {
    const { stable } = currentUpstreams(rollout);
    try {
      if (stable) {
        const manifest = await loadManifest(rollout.orgId, rollout.targetId);
        gateway.setUpstreams(rollout.orgId, rollout.targetId, { stable: stable.url, candidate: null, businessRoutes: manifest.deployment?.businessRoutes });
      }
    } catch { /* Traffic weight is already 0. */ }
    await deps.deployment?.stopCandidate({ orgId: rollout.orgId, targetId: rollout.targetId }).catch(() => undefined);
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
   * Rollback = shift staging traffic first (one in-memory write), persist after. Never lifts
   * containment. `terminal` picks the end state: rolled_back (violation/manual) or aborted.
   */
  async function rollback(
    ctx: RequestContext,
    rolloutId: string,
    reason: string,
    options: {
      detectedAtMs?: number;
      terminal?: Extract<RolloutStatus, 'rolled_back' | 'aborted'>;
      /** Metrics of the evaluation that triggered the rollback, so the step row shows the violating numbers. */
      stepMetrics?: Pick<Rollout['steps'][number], 'stable' | 'candidate' | 'invariantsPassed' | 'exploitReplayBlocked'>;
    } = {},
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
        await repo.updateStep(ctx.orgId, rolloutId, step.index, { ...step, ...options.stepMetrics, verdict: 'violation', violation: reason.slice(0, 500), endedAt: nowIso });
      }
    }
    runtime.delete(rolloutId);
    kits.delete(rolloutId);

    // Back to stable only; the candidate container stops. Containment rules are untouched.
    await retireCandidate(rollout);
    await moveIncident(ctx, rollout, { incident: 'contained_remediating', finding: 'reverted' }, `Staging canary ${terminal === 'aborted' ? 'aborted' : 'rolled back'}: ${reason}`, {
      type: 'ROLLOUT_ROLLED_BACK',
      payload: { rolloutId, findingId: rollout.findingId, status: terminal, reason, rollbackLatencyMs, candidateRequestsBeforeRollback: candidateRequests, step: rollout.currentStep },
    });
    await audits.append(ctx, {
      action: `rollout.${terminal}`, targetType: 'rollout', targetId: rolloutId, outcome: 'success',
      evidence: { incidentId: rollout.incidentId, findingId: rollout.findingId, reason, rollbackLatencyMs, candidateRequestsBeforeRollback: candidateRequests, previousStatus: rollout.status },
    });
    await notify(ctx, rollout, 'rollout_rolled_back', `Staging canary rolled back in ${rollbackLatencyMs}ms: ${reason}. No Draft PR is opened for this fix; containment stays as decided.`);
    await deps.hooks?.onRolledBack?.(ctx, ended).catch(() => undefined);
    return ended;
  }

  /**
   * Every step passed on the staging replica. Nothing is promoted anywhere: the candidate stops, the
   * finding is verified again and the Draft PR (with these steps as evidence) is the next stage.
   */
  async function pass(ctx: RequestContext, rollout: Rollout): Promise<Rollout> {
    const nowIso = clock.now().toISOString();
    const passed = await repo.update(rollout.orgId, rollout.id, ['canary'], {
      status: assertRolloutTransition(rollout.status, 'passed'), passedAt: nowIso, endedAt: nowIso, nowIso,
    });
    if (!passed) throw new ConflictError('Rollout is no longer in canary');
    runtime.delete(rollout.id);
    kits.delete(rollout.id);
    await retireCandidate(rollout);
    await moveIncident(ctx, passed, { incident: 'contained_remediating', finding: 'verified' }, 'Staging canary passed every step; the fix goes to a Draft PR for human review', {
      type: 'ROLLOUT_PASSED', payload: { rolloutId: rollout.id, findingId: rollout.findingId, commitSha: rollout.commitSha, steps: passed.steps.length },
    });
    await audits.append(ctx, {
      action: 'rollout.passed', targetType: 'rollout', targetId: rollout.id, outcome: 'success',
      evidence: { incidentId: rollout.incidentId, findingId: rollout.findingId, commitSha: rollout.commitSha },
    });
    await notify(ctx, passed, 'rollout_passed', `Staging canary passed for commit ${rollout.commitSha.slice(0, 12)}; the Draft PR carries the results.`);
    await deps.hooks?.onPassed?.(ctx, passed).catch(() => undefined);
    return passed;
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
        lastProbeMs: 0, invariantsPassed: null, exploitReplayBlocked: null, healthFailures: 0, stableBaseline: null,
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
      if (rollout.status !== 'canary') return;
      const now = clock.now();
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
        await rollback(ctx, rollout.id, decision.rollback, { detectedAtMs, stepMetrics: stepPatch });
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
        await pass(ctx, rollout);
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
     * Staging canary entry (pre-merge verification). Checks the guard, persists the rollout (the DB
     * allows one active rollout per target), runs stable + candidate on the staging replica behind
     * the gateway and opens the first canary step. Real users are never routed here.
     */
    async start(ctx: RequestContext, input: { incidentId: string; findingId: string }): Promise<Rollout> {
      if (!deps.deployment) throw new ConflictError('No deployment adapter is configured (Docker unavailable)');
      const { incident, findings } = await incidents.get(ctx, input.incidentId);
      const finding = findings.find((f) => f.id === input.findingId);
      if (!finding) throw new NotFoundError('Finding not found in incident');
      if (finding.status !== 'verified') throw new ConflictError(`Finding is ${finding.status}, not verified`);
      if (!finding.branchName) throw new ValidationError('Finding has no fix branch');
      // §14.8: the candidate is the fix target's repo (the member Blue patched), not necessarily the entry.
      const repoTargetId = finding.fixTargetId ?? incident.targetId;

      const manifest = await loadManifest(ctx.orgId, repoTargetId);
      const nowIso = clock.now().toISOString();
      const { worktreePath, currentDiffSha256 } = await deps.worktreeResolver.resolve({
        orgId: ctx.orgId, targetId: repoTargetId, incidentId: incident.id, findingId: finding.id, branchName: finding.branchName,
      });
      const trustReport = await deps.incidentsRepo.getLatestTrustReportByFinding(ctx.orgId, finding.id);
      const policy = await policies.findActiveForTarget(ctx.orgId, repoTargetId, nowIso);
      assertRolloutAllowed({
        trustReport, policy, manifest, currentDiffSha256, nowIso,
        activeRollout: await repo.findActiveByTarget(ctx.orgId, repoTargetId),
      });
      if (!policy || !trustReport) throw new ConflictError('Rollout guard invariant broken');
      const commitSha = await gitHead(worktreePath);
      const target = deploymentTarget(ctx.orgId, manifest);

      let rollout = await repo.create(ctx.orgId, {
        incidentId: incident.id, findingId: finding.id, targetId: repoTargetId, policyId: policy.id,
        commitSha, diffSha256: currentDiffSha256, canary: policy.canary, startedBy: ctx.actorId, nowIso,
      });
      await audits.append(ctx, {
        action: 'rollout.started', targetType: 'rollout', targetId: rollout.id, outcome: 'success',
        evidence: { incidentId: incident.id, findingId: finding.id, policyId: policy.id, commitSha, diffSha256: currentDiffSha256, steps: policy.canary.steps },
      });
      await moveIncident(ctx, rollout, { incident: 'rolling_out', finding: 'rolling_out' }, 'Tests and the arbiter-judge verified the fix; running a staging canary before the Draft PR', {
        type: 'ROLLOUT_STARTED', payload: { rolloutId: rollout.id, findingId: finding.id, commitSha, diffSha256: currentDiffSha256, steps: policy.canary.steps },
      });
      await notify(ctx, rollout, 'rollout_started', `Staging canary ${policy.canary.steps.join('/')}% started for commit ${commitSha.slice(0, 12)}`);

      const detectedAtMs = performance.now();
      try {
        rollout = (await repo.update(ctx.orgId, rollout.id, ['pending'], { status: assertRolloutTransition(rollout.status, 'starting'), nowIso })) ?? rollout;
        const stable = await deps.deployment.ensureStable(target);
        const candidate = await deps.deployment.startCandidate(target, worktreePath, commitSha);
        gateway.setUpstreams(ctx.orgId, repoTargetId, {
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

    /** Human stop: terminal `aborted`, same traffic shift as a rollback. */
    async abort(ctx: RequestContext, rolloutId: string, reason: string): Promise<Rollout> {
      return rollback(ctx, rolloutId, `aborted by ${ctx.actorId}: ${reason}`, { terminal: 'aborted' });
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
