import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import type { RequestContext } from '../../../core/context';
import { ConflictError, NotFoundError, ValidationError } from '../../../core/errors';
import type { AdvisorySeverity, AuditHypothesis } from '../../../contracts/incident';
import type { CampaignStatus } from '../../../contracts/campaign';
import { resolveContainedPath } from '../../../engine/guardrails/pathContainment';
import { CampaignUsageLedger } from '../../campaign/campaignUsage';
import { buildSafeChildEnv, createSecretRedactor, type SecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { SandboxExecutor } from '../../../engine/sandbox/dockerSandbox';
import type { IncidentService } from '../../incident/incidents.service';
import type { IncidentPipeline } from '../../pipeline/incidentPipeline';
import { gitToplevel } from '../../pipeline/findingWorktree';
import { createFindingWorktree, GIT_SAFE_ARGS, removeFindingWorktree } from '../../../platform/targets/targetRegistry';
import type { SecurityTargetRecord } from '../../../platform/targets/targets.repository';
import type { SystemsService } from '../../../platform/systems/systems.service';
import { systemIdFor } from '../../../platform/systems/systemDerivation';
import type { SystemDescriptor } from '../../../contracts/system';
import { ensureCoreWorker } from '../../../platform/workers/coreWorkers';
import {
  hypothesisFromCandidate,
  runTargetCampaign,
  GRAPHLESS_BRIEF,
  isGraphlessTarget,
  type RunTargetCampaignInput,
  type SystemMemberScope,
  type TargetCampaignDeps,
  type TargetCampaignResult,
} from '../../campaign/targetCampaign';
import type { AuditRunsRepository, FinishAuditRunInput } from './audits.repository';
import type { AuditRunRecord, AuditRunStatus, StartAuditInput } from './audits.schemas';

const SEVERITY_RANK: Record<AdvisorySeverity, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };

export interface AuditWorkspace {
  /** The target's directory inside a throwaway worktree under worktreesRoot (the agents' IAM scope). */
  appRoot: string;
  headCommit: string;
  cleanup(): void;
}

export interface PrepareAuditWorkspaceInput {
  auditRunId: string;
  targetRoot: string;
  worktreesRoot: string;
  baseRef: string;
}

/** Detached-from-main checkout of `baseRef`, so the campaign never reads or boots the live fixture tree. */
export function prepareAuditWorkspace(input: PrepareAuditWorkspaceInput): AuditWorkspace {
  const repoRoot = gitToplevel(input.targetRoot);
  const runShort = input.auditRunId.replace(/[^A-Za-z0-9_-]/g, '').slice(-12) || 'audit';
  const worktree = createFindingWorktree({
    repoRoot,
    worktreesRoot: input.worktreesRoot,
    sessionShort: `audit-${runShort}`,
    findingId: 'campaign',
    baseBranch: input.baseRef,
  });
  try {
    const subPath = path.relative(repoRoot, realpathSync(input.targetRoot));
    const appRoot = subPath ? path.join(worktree.worktreePath, subPath) : worktree.worktreePath;
    // node_modules is gitignored and the sandbox has no network, so it is copied in.
    const modules = path.join(input.targetRoot, 'node_modules');
    if (existsSync(modules) && !existsSync(path.join(appRoot, 'node_modules'))) {
      cpSync(modules, path.join(appRoot, 'node_modules'), { recursive: true, verbatimSymlinks: true });
    }
    const headCommit = execFileSync('git', [...GIT_SAFE_ARGS, 'rev-parse', 'HEAD'], {
      cwd: worktree.worktreePath,
      env: buildSafeChildEnv(),
      encoding: 'utf-8',
      timeout: 10_000,
    }).trim();
    return { appRoot, headCommit, cleanup: () => removeFindingWorktree(repoRoot, worktree) };
  } catch (error) {
    removeFindingWorktree(repoRoot, worktree);
    throw error;
  }
}

export interface PrepareSystemWorkspacesInput {
  runId: string;
  descriptor: SystemDescriptor;
  /** Entry member first. */
  targets: readonly SecurityTargetRecord[];
  targetsRoot: string;
  worktreesRoot: string;
  /** The entry member's ref; every other member is checked out at its base branch. */
  entryBaseRef: string;
  prepare: (input: PrepareAuditWorkspaceInput) => AuditWorkspace;
}

/**
 * Design §14.3: every member of the system in its own throwaway worktree at its own commit (the
 * commits are frozen into the campaign). On failure, already prepared worktrees are removed.
 */
export function prepareSystemWorkspaces(input: PrepareSystemWorkspacesInput): { members: SystemMemberScope[]; cleanup(): void } {
  const exposureOf = new Map(input.descriptor.members.map((m) => [m.targetId, m.exposure]));
  const workspaces: AuditWorkspace[] = [];
  const cleanup = () => {
    for (const workspace of workspaces) workspace.cleanup();
  };
  try {
    const members = input.targets.map((memberTarget, index): SystemMemberScope => {
      const targetRoot = resolveContainedPath(input.targetsRoot, memberTarget.targetId, { mustExist: true, allowRoot: false });
      const workspace = input.prepare({
        auditRunId: input.targets.length > 1 ? `${input.runId}-${memberTarget.targetId}` : input.runId,
        targetRoot,
        worktreesRoot: input.worktreesRoot,
        baseRef: index === 0 ? input.entryBaseRef : memberTarget.manifest.baseBranch,
      });
      workspaces.push(workspace);
      return {
        target: memberTarget,
        targetRoot,
        appRoot: workspace.appRoot,
        commitSha: workspace.headCommit,
        exposure: exposureOf.get(memberTarget.targetId) ?? 'public',
      };
    });
    return { members, cleanup };
  } catch (error) {
    cleanup();
    throw error;
  }
}

export interface AuditServiceDeps extends Omit<TargetCampaignDeps, 'sandbox'> {
  repo: AuditRunsRepository;
  incidents: IncidentService;
  pipeline: IncidentPipeline;
  /** Without a sandbox no campaign can boot the target; the run fails honestly instead. */
  sandbox?: SandboxExecutor;
  onError?: (scope: string, summary: string) => void;
  /**
   * Design §14.6: resolves a target to its system (one audit per system). Absent = every target
   * is a system of one (tests).
   */
  systems?: Pick<SystemsService, 'resolveRunnable'>;
  /** Seams for tests; production runs the real campaign in a real git worktree. */
  runCampaign?: (deps: TargetCampaignDeps, input: RunTargetCampaignInput) => Promise<TargetCampaignResult>;
  prepareWorkspace?: (input: PrepareAuditWorkspaceInput) => AuditWorkspace;
}

export interface StartAuditResult {
  auditRunId: string;
  status: AuditRunStatus;
}

/** Who started the run. Never client-supplied: the scheduler, the anomaly job and the watchdog pass theirs. */
export type AuditTrigger = 'manual' | 'scheduled' | 'runtime' | 'watchdog';

/**
 * Plan 6.10 (design §13): a runtime anomaly or a contextual threat bulletin starts a FOCUSED
 * campaign instead of opening an incident. The brief says what was seen and which playbook to start
 * with; an incident (source `runtime` for anomalies) opens only for a judge-confirmed candidate.
 */
export interface AuditFocus {
  brief: string;
  incidentSource: 'audit' | 'runtime';
  /** Playbooks to run (by anomaly kind or vulnerability class) and the observed routes. */
  playbookIds: readonly string[];
  routes?: ReadonlyArray<{ method: string; path: string }>;
  onIncidentsOpened?: (incidentIds: string[]) => Promise<void>;
}

export interface StartAuditOptions {
  trigger?: AuditTrigger;
  focus?: AuditFocus;
}

export interface AuditService {
  start(ctx: RequestContext, input: StartAuditInput, options?: StartAuditOptions): Promise<StartAuditResult>;
  get(ctx: RequestContext, auditRunId: string): Promise<AuditRunRecord>;
  list(ctx: RequestContext, options: { targetId?: string; systemId?: string; limit: number }): Promise<AuditRunRecord[]>;
  /** Resolves once every background run started so far has finished (tests, shutdown). */
  idle(): Promise<void>;
}

function summarizeError(error: unknown, redactor: SecretRedactor): string {
  if (!(error instanceof Error)) return 'Audit failed';
  return redactor.redact(`${error.name}: ${error.message}`.replace(/\s+/g, ' ')).slice(0, 500);
}

/** Tier T2 focus: the API playbooks; anything they cannot match falls back to open-hunt. */
export const GRAPHLESS_PLAYBOOKS = ['api1-bola', 'api2-broken-auth', 'api3-bopla', 'api5-bfla', 'api6-flow-race'];

const CAMPAIGN_FAILURE_STATUSES: readonly CampaignStatus[] = ['failed', 'cancelled'];

/**
 * Flow B on demand, Red Team Engine v2: one red-team campaign (red-lead, surface-mapper and the
 * applicable playbook hunters) runs against a throwaway worktree of the target, and every candidate
 * the Arbiter's differential oracle confirms becomes one `source: 'audit'` incident, enqueued most
 * severe first. The incident's exploit step re-confirms that candidate on a fresh instance. One run
 * per target at a time; the run stays `running` until the campaign closes.
 */
export function createAuditService(deps: AuditServiceDeps): AuditService {
  const runCampaign = deps.runCampaign ?? runTargetCampaign;
  const prepareWorkspace = deps.prepareWorkspace ?? prepareAuditWorkspace;
  const inFlight = new Set<string>();

  /** Without a systems service every target is a system of one. */
  async function systemOfOne(orgId: string, targetId: string | null): Promise<SystemDescriptor> {
    if (!targetId) throw new ValidationError('targetId is required');
    const target = await deps.targets.getByTargetId(orgId, targetId);
    if (!target) throw new NotFoundError(`Target '${targetId}' not found`);
    return {
      systemId: systemIdFor([targetId]),
      members: [{ targetId, displayName: target.displayName, exposure: 'public' }],
      links: [],
      origin: 'derived',
      error: null,
    };
  }
  const running = new Set<Promise<void>>();
  void deps.repo.failInterrupted(deps.clock.now().toISOString()).catch(() => undefined);

  async function execute(
    ctx: RequestContext,
    run: AuditRunRecord,
    target: SecurityTargetRecord,
    system: { descriptor: SystemDescriptor; targets: SecurityTargetRecord[] },
    focus?: AuditFocus,
  ): Promise<void> {
    const orgSecrets = deps.collectOrgSecrets ? await deps.collectOrgSecrets(ctx.orgId).catch(() => []) : [];
    const redactor = createSecretRedactor(orgSecrets);
    // No incident exists while the campaign runs: the run records the totals, and the incidents it
    // opens are billed an even share each (design §11 "cost per confirmed finding").
    const usage = new CampaignUsageLedger();
    const finish = (status: Exclude<AuditRunStatus, 'running'>, extra: Omit<FinishAuditRunInput, 'status' | 'completedAt'>) => {
      const totals = usage.totals();
      return deps.repo.finish(ctx.orgId, run.id, {
        status,
        completedAt: deps.clock.now().toISOString(),
        modelId: totals.dominantModelId,
        inputTokens: totals.inputTokens,
        outputTokens: totals.outputTokens,
        estimatedUsd: totals.estimatedUsd,
        ...extra,
      });
    };

    try {
      if (!deps.sandbox) {
        await finish('failed', { error: 'No sandbox is configured; a red-team campaign cannot boot the target' });
        return;
      }
      const owner = target.ownerPrincipalId;
      const arbiter = await ensureCoreWorker(deps.workers, ctx, 'arbiter', owner, { workspaceRoot: deps.worktreesRoot });
      // §14.3: every member is checked out at its own commit; the commits are frozen into the campaign.
      // A diff-scoped run audits the current base branch; its baseRef is only the diff base.
      const prepared = prepareSystemWorkspaces({
        runId: run.id,
        descriptor: system.descriptor,
        targets: system.targets,
        targetsRoot: deps.targetsRoot,
        worktreesRoot: deps.worktreesRoot,
        entryBaseRef: run.auditScope === 'diff_scoped' ? target.manifest.baseBranch : (run.baseRef ?? target.manifest.baseBranch),
        prepare: prepareWorkspace,
      });
      const { members } = prepared;
      // Design §11.2 T2: a graph-less member gets the API playbooks as a focus (their graph predicates
      // can only match OpenAPI routes); open-hunt covers whatever is crawled live.
      const graphless = system.targets.some((t) => isGraphlessTarget(t.manifest));
      const effectiveFocus: Pick<AuditFocus, 'playbookIds' | 'routes'> | undefined =
        focus ?? (graphless ? { playbookIds: GRAPHLESS_PLAYBOOKS } : undefined);
      let result: TargetCampaignResult;
      try {
        const entry = members[0]!;
        await deps.repo.setHeadCommit(ctx.orgId, run.id, entry.commitSha!);
        const scopeLine =
          system.targets.length > 1
            ? `system ${system.descriptor.systemId} (${system.targets.map((t) => t.targetId).join(', ')})`
            : target.targetId;
        result = await runCampaign(
          { ...deps, sandbox: deps.sandbox },
          {
            ctx,
            target,
            targetRoot: entry.targetRoot,
            appRoot: entry.appRoot,
            system: { descriptor: system.descriptor, members },
            usage,
            kind: run.trigger === 'runtime' || run.trigger === 'watchdog' ? 'runtime' : 'audit',
            ...(effectiveFocus ? { focus: { playbookIds: effectiveFocus.playbookIds, ...(effectiveFocus.routes ? { routes: effectiveFocus.routes } : {}) } } : {}),
            findingKey: 'campaign',
            accountableHumanId: owner,
            sessionId: run.id,
            onCampaignCreated: (campaignId) => deps.repo.setCampaign(ctx.orgId, run.id, campaignId),
            brief: focus
              ? `Focused run ${run.id} (${run.trigger}) of ${scopeLine}. ${focus.brief}${graphless ? ` ${GRAPHLESS_BRIEF}` : ''}`
              : graphless
                ? `Audit run ${run.id} (${run.trigger}) of ${scopeLine}. ${GRAPHLESS_BRIEF}`
                : run.auditScope === 'diff_scoped' && run.baseRef
                ? `Audit run ${run.id} (${run.trigger}) of ${scopeLine}: prioritize routes changed since ${run.baseRef}, but every applicable playbook must still run.`
                : `Audit run ${run.id} (${run.trigger}) of ${scopeLine}: full red-team campaign.`,
          },
        );
      } finally {
        prepared.cleanup();
      }

      // Grounded in the code graph before any incident exists; an ungroundable candidate is dropped.
      // A finding is grounded in, and its incident opened on, the member its exploit entered.
      const findings: Array<{ hypothesis: AuditHypothesis; candidateId: string; entryTargetId: string }> = [];
      for (const confirmed of result.confirmed) {
        const entryTargetId = confirmed.candidate.entryService ?? target.targetId;
        try {
          const graph = result.memberGraphs.get(entryTargetId) ?? result.codeGraph;
          findings.push({ hypothesis: hypothesisFromCandidate(confirmed.candidate, graph), candidateId: confirmed.candidate.id, entryTargetId });
        } catch (error) {
          deps.onError?.('audit.ground', summarizeError(error, redactor));
        }
      }
      findings.sort((a, b) => SEVERITY_RANK[a.hypothesis.severity] - SEVERITY_RANK[b.hypothesis.severity]);
      const hypotheses = findings.map((f) => f.hypothesis);

      if (findings.length === 0 && CAMPAIGN_FAILURE_STATUSES.includes(result.campaign.status)) {
        await finish('failed', { hypotheses, error: redactor.redact(`Campaign ${result.campaign.id}: ${result.summary}`).slice(0, 500) });
        return;
      }
      if (findings.length === 0 && result.campaign.status === 'closed_inconclusive') {
        // Not a clean bill: say which cells were never evidenced instead of reporting "0 incidents".
        await finish('inconclusive', { hypotheses, error: redactor.redact(`Campaign ${result.campaign.id}: ${result.summary}`).slice(0, 1000) });
        return;
      }

      const incidentIds: string[] = [];
      for (const { hypothesis, candidateId, entryTargetId } of findings) {
        const source = focus?.incidentSource ?? 'audit';
        const incident = await deps.incidents.open(ctx, {
          source,
          workerId: arbiter.id,
          targetId: entryTargetId,
          accountableHumanId: owner,
          severity: hypothesis.severity,
          title: `[${source === 'runtime' ? 'RUNTIME' : 'AUDIT'}] ${hypothesis.title}`.slice(0, 240),
        });
        await deps.incidents.patchDetail(ctx, incident.id, {
          hypothesis,
          campaignCandidate: { campaignId: result.campaign.id, candidateId },
        });
        await deps.incidents.emitEvent(ctx, incident.id, 'THREAT_MODEL_READY', {
          auditRunId: run.id,
          campaignId: result.campaign.id,
          candidateId,
          hypothesisId: hypothesis.id,
          cweId: hypothesis.cweId,
          severity: hypothesis.severity,
          affectedFiles: hypothesis.affectedFiles,
        });
        incidentIds.push(incident.id);
      }
      await finish('completed', { hypotheses, incidentIds });
      await usage.billTo(deps.costRecorder, ctx, incidentIds);
      if (incidentIds.length > 0) await focus?.onIncidentsOpened?.(incidentIds).catch((error) => deps.onError?.('audit.focus', summarizeError(error, redactor)));
      // Enqueued after the run is recorded, most severe first.
      for (const incidentId of incidentIds) deps.pipeline.enqueue(ctx.orgId, incidentId);
    } catch (error) {
      const summary = summarizeError(error, redactor);
      deps.onError?.('audit.run', summary);
      await finish('failed', { error: summary }).catch(() => undefined);
    }
  }

  return {
    async start(ctx, input, options = {}) {
      // §14.6: one audit per system; a targetId resolves to the system it belongs to.
      const descriptor: SystemDescriptor = deps.systems
        ? await deps.systems.resolveRunnable(ctx.orgId, {
            ...(input.systemId ? { systemId: input.systemId } : {}),
            ...(input.targetId ? { targetId: input.targetId } : {}),
          })
        : await systemOfOne(ctx.orgId, input.targetId ?? null);
      if (input.targetId && !descriptor.members.some((m) => m.targetId === input.targetId)) {
        throw new ValidationError(`Target '${input.targetId}' is not a member of system '${descriptor.systemId}'`);
      }
      // Entry member: the requested target, else the first public-facing member.
      const entryId =
        input.targetId ?? descriptor.members.find((m) => m.exposure === 'public')?.targetId ?? descriptor.members[0]!.targetId;
      const key = `${ctx.orgId}:${descriptor.systemId}`;
      const busy = `An audit of ${descriptor.members.length > 1 ? `system '${descriptor.systemId}'` : `'${entryId}'`} is already running`;
      if (inFlight.has(key)) throw new ConflictError(busy);
      inFlight.add(key);
      let started = false;
      try {
        const targets: SecurityTargetRecord[] = [];
        for (const id of [entryId, ...descriptor.members.map((m) => m.targetId).filter((id) => id !== entryId)]) {
          const record = await deps.targets.getByTargetId(ctx.orgId, id);
          if (!record) throw new NotFoundError(`Target '${id}' not found`);
          targets.push(record);
        }
        const target = targets[0]!;
        if (await deps.repo.findRunningBySystem(ctx.orgId, descriptor.systemId)) throw new ConflictError(busy);
        for (const member of targets) {
          // Runs recorded before systems existed carry no systemId.
          if (await deps.repo.findRunning(ctx.orgId, member.targetId)) throw new ConflictError(busy);
        }
        const run = await deps.repo.create({
          orgId: ctx.orgId,
          targetId: entryId,
          systemId: descriptor.systemId,
          auditScope: input.auditScope,
          baseRef: input.baseRef ?? null,
          requestedBy: ctx.actorId,
          startedAt: deps.clock.now().toISOString(),
          trigger: options.trigger ?? 'manual',
        });

        // Honest, zero-token refusal: never pretend to audit a runtime we cannot boot. A language the
        // graph cannot parse is fine (tier T2) as long as the manifest names a container image.
        if (targets.some((t) => isGraphlessTarget(t.manifest) && !t.manifest.sandboxBuild?.baseImage)) {
          await deps.repo.finish(ctx.orgId, run.id, {
            status: 'unsupported_runtime',
            completedAt: deps.clock.now().toISOString(),
          });
          return { auditRunId: run.id, status: 'unsupported_runtime' };
        }

        started = true;
        const job = execute(ctx, run, target, { descriptor, targets }, options.focus).finally(() => {
          inFlight.delete(key);
          running.delete(job);
        });
        running.add(job);
        return { auditRunId: run.id, status: 'running' };
      } finally {
        if (!started) inFlight.delete(key);
      }
    },

    async get(ctx, auditRunId) {
      const run = await deps.repo.get(ctx.orgId, auditRunId);
      if (!run) throw new NotFoundError(`Audit run '${auditRunId}' not found`);
      return run;
    },

    list(ctx, options) {
      return deps.repo.list(ctx.orgId, options);
    },

    async idle() {
      while (running.size > 0) await Promise.allSettled([...running]);
    },
  };
}
