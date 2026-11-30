import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import type { RequestContext } from '../../../core/context';
import { ConflictError, NotFoundError } from '../../../core/errors';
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
import { ensureCoreWorker } from '../../../platform/workers/coreWorkers';
import {
  hypothesisFromCandidate,
  runTargetCampaign,
  type RunTargetCampaignInput,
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

export interface AuditServiceDeps extends Omit<TargetCampaignDeps, 'sandbox'> {
  repo: AuditRunsRepository;
  incidents: IncidentService;
  pipeline: IncidentPipeline;
  /** Without a sandbox no campaign can boot the target; the run fails honestly instead. */
  sandbox?: SandboxExecutor;
  onError?: (scope: string, summary: string) => void;
  /** Seams for tests; production runs the real campaign in a real git worktree. */
  runCampaign?: (deps: TargetCampaignDeps, input: RunTargetCampaignInput) => Promise<TargetCampaignResult>;
  prepareWorkspace?: (input: PrepareAuditWorkspaceInput) => AuditWorkspace;
}

export interface StartAuditResult {
  auditRunId: string;
  status: AuditRunStatus;
}

export interface AuditService {
  /** `trigger` is never client-supplied: only the scheduler passes `scheduled`. */
  start(ctx: RequestContext, input: StartAuditInput, options?: { trigger?: 'manual' | 'scheduled' }): Promise<StartAuditResult>;
  get(ctx: RequestContext, auditRunId: string): Promise<AuditRunRecord>;
  list(ctx: RequestContext, options: { targetId?: string; limit: number }): Promise<AuditRunRecord[]>;
  /** Resolves once every background run started so far has finished (tests, shutdown). */
  idle(): Promise<void>;
}

function summarizeError(error: unknown, redactor: SecretRedactor): string {
  if (!(error instanceof Error)) return 'Audit failed';
  return redactor.redact(`${error.name}: ${error.message}`.replace(/\s+/g, ' ')).slice(0, 500);
}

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
  const running = new Set<Promise<void>>();
  void deps.repo.failInterrupted(deps.clock.now().toISOString()).catch(() => undefined);

  async function execute(ctx: RequestContext, run: AuditRunRecord, target: SecurityTargetRecord): Promise<void> {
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
      const { manifest } = target;
      const owner = target.ownerPrincipalId;
      const arbiter = await ensureCoreWorker(deps.workers, ctx, 'arbiter', owner, { workspaceRoot: deps.worktreesRoot });
      const targetRoot = resolveContainedPath(deps.targetsRoot, target.targetId, { mustExist: true, allowRoot: false });
      const workspace = prepareWorkspace({
        auditRunId: run.id,
        targetRoot,
        worktreesRoot: deps.worktreesRoot,
        // A diff-scoped run audits the current base branch; its baseRef is only the diff base.
        baseRef: run.auditScope === 'diff_scoped' ? manifest.baseBranch : (run.baseRef ?? manifest.baseBranch),
      });

      let result: TargetCampaignResult;
      try {
        await deps.repo.setHeadCommit(ctx.orgId, run.id, workspace.headCommit);
        result = await runCampaign(
          { ...deps, sandbox: deps.sandbox },
          {
            ctx,
            target,
            targetRoot,
            appRoot: workspace.appRoot,
            usage,
            kind: 'audit',
            findingKey: 'campaign',
            accountableHumanId: owner,
            sessionId: run.id,
            brief:
              run.auditScope === 'diff_scoped' && run.baseRef
                ? `Audit run ${run.id} (${run.trigger}) of ${target.targetId}: prioritize routes changed since ${run.baseRef}, but every applicable playbook must still run.`
                : `Audit run ${run.id} (${run.trigger}) of ${target.targetId}: full-service red-team campaign.`,
          },
        );
      } finally {
        workspace.cleanup();
      }

      // Grounded in the code graph before any incident exists; an ungroundable candidate is dropped.
      const findings: Array<{ hypothesis: AuditHypothesis; candidateId: string }> = [];
      for (const confirmed of result.confirmed) {
        try {
          findings.push({ hypothesis: hypothesisFromCandidate(confirmed.candidate, result.codeGraph), candidateId: confirmed.candidate.id });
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
      for (const { hypothesis, candidateId } of findings) {
        const incident = await deps.incidents.open(ctx, {
          source: 'audit',
          workerId: arbiter.id,
          targetId: target.targetId,
          accountableHumanId: owner,
          severity: hypothesis.severity,
          title: `[AUDIT] ${hypothesis.title}`.slice(0, 240),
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
      const key = `${ctx.orgId}:${input.targetId}`;
      if (inFlight.has(key)) throw new ConflictError(`An audit of '${input.targetId}' is already running`);
      inFlight.add(key);
      let started = false;
      try {
        const target = await deps.targets.getByTargetId(ctx.orgId, input.targetId);
        if (!target) throw new NotFoundError(`Target '${input.targetId}' not found`);
        if (await deps.repo.findRunning(ctx.orgId, input.targetId)) {
          throw new ConflictError(`An audit of '${input.targetId}' is already running`);
        }
        const run = await deps.repo.create({
          orgId: ctx.orgId,
          targetId: input.targetId,
          auditScope: input.auditScope,
          baseRef: input.baseRef ?? null,
          requestedBy: ctx.actorId,
          startedAt: deps.clock.now().toISOString(),
          trigger: options.trigger ?? 'manual',
        });

        // Honest, zero-token refusal: never pretend to audit a runtime we cannot boot or patch.
        if (target.manifest.runtime.language === 'other') {
          await deps.repo.finish(ctx.orgId, run.id, {
            status: 'unsupported_runtime',
            completedAt: deps.clock.now().toISOString(),
          });
          return { auditRunId: run.id, status: 'unsupported_runtime' };
        }

        started = true;
        const job = execute(ctx, run, target).finally(() => {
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
