import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, realpathSync, statSync } from 'node:fs';
import path from 'node:path';
import type { RequestContext } from '../../../core/context';
import type { AuditRepository } from '../../../core/audit/auditRepository';
import { ConflictError, NotFoundError } from '../../../core/errors';
import type { VaultCrypto } from '../../../core/security';
import type { Clock } from '../../../core/security/ports';
import { runReconPhase, type ReconDiagnostics, type ReconPhaseOptions } from '../../../workforce/roles/recon-threat-modeler/reconRunner';
import type { FleetKnowledgeGraph } from '../../../engine/code-graph';
import type { FleetGraphService } from '../../../platform/fleet/fleetGraph.service';
import type { AdvisorySeverity, AuditHypothesis } from '../../../contracts/incident';
import type { ThreatModelArtifact } from '../../../contracts/types';
import { resolveContainedPath } from '../../../engine/guardrails/pathContainment';
import { buildSafeChildEnv, createSecretRedactor, type SecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { SandboxExecutor } from '../../../engine/sandbox/dockerSandbox';
import type { IncidentService } from '../../incident/incidents.service';
import type { IncidentPipeline } from '../../pipeline/incidentPipeline';
import { gitToplevel } from '../../pipeline/03-exploit.step';
import { bestEffortCostTelemetry, estimateLlmCostUsd, type CostTelemetry } from '../../../integrations/llm/costRecorder';
import type { WorkerModelResolver } from '../../../integrations/llm/modelRegistry';
import { decryptTargetDotEnv } from '../../../platform/targets/targetEnvVault';
import { createFindingWorktree, GIT_SAFE_ARGS, removeFindingWorktree } from '../../../platform/targets/targetRegistry';
import type { SecurityTargetRecord, SecurityTargetsRepository } from '../../../platform/targets/targets.repository';
import type { CapabilityGrantRepository } from '../../../platform/workers/capabilityGrant.repository';
import { ensureCoreWorker, requireCoreProfile } from '../../../platform/workers/coreWorkers';
import { compileSystemPrompt, encodeRuntimeBindingRef } from '../../../platform/workers/workerProfiles';
import type { WorkerService } from '../../../platform/workers/workers.service';
import type { AuditRunsRepository, FinishAuditRunInput } from './audits.repository';
import type { AuditRunRecord, AuditRunStatus, StartAuditInput } from './audits.schemas';

const SEVERITY_RANK: Record<AdvisorySeverity, number> = { CRITICAL: 0, HIGH: 1, MEDIUM: 2, LOW: 3 };
const MAX_FILES = 20;
const MAX_ENTRYPOINTS = 20;
/** On-demand Recon has no session clock to share; slower catalog models need more than a DAG node. */
const RECON_TIMEOUT_MS = 10 * 60_000;
const RECON_STEP_TIMEOUT_MS = 3 * 60_000;

/** `src/a.ts:12` / `src/a.ts:12-20` / `src/a.ts#L12` -> `src/a.ts`. */
function stripLineSuffix(location: string): string {
  return location.trim().replace(/(#L\d+(-L?\d+)?|:\d+(:\d+)?(-\d+)?)$/, '');
}

function clip(text: string, max: number): string {
  const trimmed = text.trim();
  return trimmed.length > max ? trimmed.slice(0, max) : trimmed;
}

/** A model-named file is kept only if it is a real file inside the audited tree (no traversal, no secrets). */
function containedFile(appRoot: string, candidate: string): string | null {
  const relative = stripLineSuffix(candidate).replace(/^\.\//, '');
  if (!relative || path.isAbsolute(relative)) return null;
  try {
    const resolved = resolveContainedPath(appRoot, relative, { mustExist: true, allowRoot: false });
    if (!statSync(resolved).isFile()) return null;
    return path.relative(realpathSync(appRoot), resolved).split(path.sep).join('/');
  } catch {
    return null;
  }
}

/**
 * Recon's threat model -> exploit-step hypotheses, most severe first. Affected files are filtered to
 * existing files inside `appRoot`; a hypothesis with none left is dropped (it could never be
 * exploited or patched). Entry points are the threat model's, matched by file.
 */
export function toAuditHypotheses(threatModel: ThreatModelArtifact, appRoot: string): AuditHypothesis[] {
  const hypotheses: AuditHypothesis[] = [];
  for (const raw of threatModel.hypotheses) {
    const files = [...new Set(raw.affectedFiles.map((file) => containedFile(appRoot, file)).filter((f): f is string => f !== null))]
      .slice(0, MAX_FILES)
      .map((file) => clip(file, 500));
    if (files.length === 0) continue;
    const entrypoints = threatModel.entrypoints
      .filter((entry) => {
        const file = containedFile(appRoot, entry.location);
        return file !== null && files.includes(file);
      })
      .slice(0, MAX_ENTRYPOINTS)
      .map((entry) => ({
        kind: entry.kind,
        methodOrAction: clip(entry.methodOrAction, 200),
        location: clip(entry.location, 500),
      }));
    hypotheses.push({
      id: clip(raw.id, 120),
      origin: 'recon',
      title: clip(raw.title, 240),
      cweId: clip(raw.cweId, 40),
      severity: raw.severity,
      attackVector: clip(raw.attackVector, 2000),
      affectedFiles: files,
      entrypoints,
      ...(raw.tt77ControlRef ? { tt77ControlRef: clip(raw.tt77ControlRef, 120) } : {}),
    });
  }
  // Array.prototype.sort is stable: equal severities keep Recon's order.
  return hypotheses.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]);
}

export interface AuditWorkspace {
  /** The target's directory inside a throwaway worktree under worktreesRoot (Recon's IAM scope). */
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

/** Detached-from-main checkout of `baseRef`, so Recon never reads the live fixture tree. */
export function prepareAuditWorkspace(input: PrepareAuditWorkspaceInput): AuditWorkspace {
  const repoRoot = gitToplevel(input.targetRoot);
  const runShort = input.auditRunId.replace(/[^A-Za-z0-9_-]/g, '').slice(-12) || 'audit';
  const worktree = createFindingWorktree({
    repoRoot,
    worktreesRoot: input.worktreesRoot,
    sessionShort: `audit-${runShort}`,
    findingId: 'recon',
    baseBranch: input.baseRef,
  });
  try {
    const subPath = path.relative(repoRoot, realpathSync(input.targetRoot));
    const appRoot = subPath ? path.join(worktree.worktreePath, subPath) : worktree.worktreePath;
    // node_modules is gitignored; Recon reads dependency code through the code graph.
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

/** Recon only reads code; a sandbox call would be denied by its grants anyway. */
const refusingSandbox: SandboxExecutor = {
  run: async () => {
    throw new Error('Recon has no sandbox');
  },
  checkHealth: async () => ({ status: 'docker_unavailable', detail: 'Recon has no sandbox' }),
};

export interface AuditServiceDeps {
  repo: AuditRunsRepository;
  targets: SecurityTargetsRepository;
  incidents: IncidentService;
  pipeline: IncidentPipeline;
  workers: WorkerService;
  capabilityGrantRepository: CapabilityGrantRepository;
  auditRepository: AuditRepository;
  clock: Clock;
  resolveWorkerModel: WorkerModelResolver;
  collectOrgSecrets?: (orgId: string) => Promise<string[]>;
  vaultCrypto?: VaultCrypto;
  fixturesRoot: string;
  worktreesRoot: string;
  costRecorder?: CostTelemetry;
  fleetGraphService?: Pick<FleetGraphService, 'getFleetGraph'>;
  fleetGraphProvider?: (orgId: string) => Promise<FleetKnowledgeGraph> | FleetKnowledgeGraph;
  onError?: (scope: string, summary: string) => void;
  /** Seams for tests; production uses the real Recon phase and git worktree. */
  runRecon?: (options: ReconPhaseOptions) => Promise<{ threatModel: ThreatModelArtifact | null }>;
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

function describeMissingThreatModel(diagnostics: ReconDiagnostics | null, redactor: SecretRedactor): string {
  const base = 'Recon did not emit a valid threat model';
  if (!diagnostics) return base;
  const detail = `${base} (${diagnostics.steps} step(s), ${diagnostics.emitAttempts} emit attempt(s)`;
  const lastError = diagnostics.emitErrors[diagnostics.emitErrors.length - 1];
  return redactor.redact(lastError ? `${detail}; last rejection: ${lastError})` : `${detail})`).slice(0, 500);
}

function summarizeError(error: unknown, redactor: SecretRedactor): string {
  if (!(error instanceof Error)) return 'Audit failed';
  return redactor.redact(`${error.name}: ${error.message}`.replace(/\s+/g, ' ')).slice(0, 500);
}

/**
 * Flow B on demand: Recon & Threat Modeler reads one target in a throwaway worktree, and every
 * hypothesis it can ground in real files becomes one `source: 'audit'` incident, enqueued most
 * severe first into the incident pipeline (exploit -> contain -> engagement). One run per target
 * at a time.
 */
export function createAuditService(deps: AuditServiceDeps): AuditService {
  const runRecon = deps.runRecon ?? runReconPhase;
  const prepareWorkspace = deps.prepareWorkspace ?? prepareAuditWorkspace;
  const inFlight = new Set<string>();
  const running = new Set<Promise<void>>();
  void deps.repo.failInterrupted(deps.clock.now().toISOString()).catch(() => undefined);

  async function execute(ctx: RequestContext, run: AuditRunRecord, target: SecurityTargetRecord): Promise<void> {
    const orgSecrets = deps.collectOrgSecrets ? await deps.collectOrgSecrets(ctx.orgId).catch(() => []) : [];
    const redactor = createSecretRedactor(orgSecrets);
    let modelId: string | null = null;
    let inputTokens = 0;
    let outputTokens = 0;
    let diagnostics: ReconDiagnostics | null = null;
    const finish = (status: Exclude<AuditRunStatus, 'running'>, extra: Omit<FinishAuditRunInput, 'status' | 'completedAt'>) =>
      deps.repo.finish(ctx.orgId, run.id, {
        status,
        completedAt: deps.clock.now().toISOString(),
        modelId,
        inputTokens,
        outputTokens,
        estimatedUsd: modelId ? estimateLlmCostUsd(modelId, inputTokens, outputTokens) : null,
        ...extra,
      });

    try {
      const { manifest } = target;
      const owner = target.ownerPrincipalId;
      const scopes = { workspaceRoot: deps.worktreesRoot };
      const recon = await ensureCoreWorker(deps.workers, ctx, 'recon-threat-modeler', owner, scopes);
      const arbiter = await ensureCoreWorker(deps.workers, ctx, 'arbiter', owner, scopes);
      const targetRoot = resolveContainedPath(deps.fixturesRoot, target.targetId, { mustExist: true, allowRoot: false });
      const resolved = await deps.resolveWorkerModel(ctx.orgId, recon.runtimeBindingRef);
      modelId = resolved.modelId;
      const profile = requireCoreProfile('recon-threat-modeler');

      const workspace = prepareWorkspace({
        auditRunId: run.id,
        targetRoot,
        worktreesRoot: deps.worktreesRoot,
        // A diff-scoped run audits the current base branch; its baseRef is only the diff base.
        baseRef: run.auditScope === 'diff_scoped' ? manifest.baseBranch : (run.baseRef ?? manifest.baseBranch),
      });
      let hypotheses: AuditHypothesis[];
      let threatModel: ThreatModelArtifact | null;
      const encryptedEnv = deps.vaultCrypto
        ? await deps.targets.getEncryptedEnv(ctx.orgId, target.targetId)
        : null;
      const vaultedEnv = deps.vaultCrypto ? decryptTargetDotEnv(deps.vaultCrypto, encryptedEnv) : null;
      const fleetGraphProvider = deps.fleetGraphProvider
        ? () => deps.fleetGraphProvider!(ctx.orgId)
        : deps.fleetGraphService
          ? async () => (await deps.fleetGraphService!.getFleetGraph(ctx.orgId)).fleet
          : undefined;
      try {
        await deps.repo.setHeadCommit(ctx.orgId, run.id, workspace.headCommit);
        ({ threatModel } = await runRecon({
          model: resolved.model,
          callSettings: resolved.callSettings,
          systemPrompt: compileSystemPrompt({
            displayName: profile.displayName,
            roleTitle: profile.roleTitle,
            jd: profile.jd,
            runtimeBindingRef: recon.runtimeBindingRef ?? encodeRuntimeBindingRef({ skillPacks: profile.skillPacks }),
          }),
          toolsContext: {
            orgId: ctx.orgId,
            workerId: recon.id,
            sessionId: run.id,
            workspaceRoot: workspace.appRoot,
            capabilityGrantRepository: deps.capabilityGrantRepository,
            auditRepository: deps.auditRepository,
            clock: deps.clock,
            sandboxExecutor: refusingSandbox,
            secretRedactor: redactor,
            findingWorktrees: new Map(),
            ...(fleetGraphProvider ? { fleetGraphProvider } : {}),
          },
          targetId: target.targetId,
          auditScope: run.auditScope === 'diff_scoped' ? 'diff_scoped' : 'full_service',
          baseRef: run.baseRef ?? undefined,
          ...(manifest.sourceRoots ? { sourceRoots: manifest.sourceRoots } : {}),
          envFile: manifest.runtime.envFile,
          ...(vaultedEnv ? { envOverrides: vaultedEnv.envMap } : {}),
          timeoutMs: RECON_TIMEOUT_MS,
          stepTimeoutMs: RECON_STEP_TIMEOUT_MS,
          onDiagnostics: (value) => {
            diagnostics = value;
          },
          onUsage: (usage) => {
            inputTokens += usage.inputTokens;
            outputTokens += usage.outputTokens;
          },
        }));
        // Files are checked against the worktree before it is removed.
        hypotheses = threatModel ? toAuditHypotheses(threatModel, workspace.appRoot) : [];
      } finally {
        workspace.cleanup();
      }

      if (!threatModel) {
        await finish('failed', { error: describeMissingThreatModel(diagnostics, redactor) });
        return;
      }
      if (threatModel.detectedStack.runtimeSupport === 'unsupported_runtime') {
        await finish('unsupported_runtime', { hypotheses });
        return;
      }

      const incidentIds: string[] = [];
      for (const hypothesis of hypotheses) {
        const incident = await deps.incidents.open(ctx, {
          source: 'audit',
          workerId: arbiter.id,
          targetId: target.targetId,
          accountableHumanId: owner,
          severity: hypothesis.severity,
          title: `[AUDIT] ${hypothesis.title}`.slice(0, 240),
        });
        await deps.incidents.patchDetail(ctx, incident.id, { hypothesis });
        await deps.incidents.emitEvent(ctx, incident.id, 'THREAT_MODEL_READY', {
          auditRunId: run.id,
          hypothesisId: hypothesis.id,
          cweId: hypothesis.cweId,
          severity: hypothesis.severity,
          affectedFiles: hypothesis.affectedFiles,
          workerId: recon.id,
        });
        incidentIds.push(incident.id);
      }
      // Recon ran before any incident existed: its tokens are billed to the most severe one so the
      // incident cost view includes them; the run row keeps the same totals.
      if (incidentIds[0] && modelId) {
        await bestEffortCostTelemetry(deps.costRecorder)?.recordLlmUsage(ctx, {
          incidentId: incidentIds[0],
          role: 'recon-threat-modeler',
          modelId,
          inputTokens,
          outputTokens,
        });
      }
      await finish('completed', { hypotheses, incidentIds });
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
