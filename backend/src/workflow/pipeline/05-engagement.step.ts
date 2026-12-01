import { readFileSync, realpathSync } from 'node:fs';
import type { SkillVersionsRepository } from '../../workforce/skills/skillVersions.repository';
import { parseDotEnvText } from '../../platform/targets/targetEnvVault';
import path from 'node:path';
import type { ContextPackRoundInput } from '../../workforce/harness/engagement/contextPack';
import { gitExec, type EngagementAgentRuntime } from '../../workforce/harness/engagement/engagementRuntime';
import { resolveExploitSubject, subjectNpmPackage } from '../../workforce/harness/exploitSubject';
import { isTestFilePath } from '../../workforce/harness/tools';
import type { ScenarioRuntime } from '../../workforce/roles/arbiter/arbiter';
import {
  buildBlueContext,
  runEngagement,
  type CandidateWorkspace,
  type EngagementFinding,
  type EngagementRecorder,
  type PatchVerifier,
} from '../../workforce/roles/arbiter/engagementLoop';
import { createGitVerificationRepo, runPatchVerification, type PatchJudgeRuling } from '../../workforce/roles/arbiter/patchVerification';
import type { JudgeSessionOutcome } from '../../workforce/roles/arbiter/judge';
import { createBlueTeam } from '../../workforce/harness/engagement/blueTeam';
import { createPatchBreaker } from '../../workforce/harness/engagement/patchBreaker';
import { proposeFixTarget } from '../../workforce/harness/engagement/fixTargetSelection';
import { resolveTestPrincipals } from '../../workforce/harness/principals';
import type { AutonomyPolicyReader } from '../../workforce/roles/patch-engineer/changeClassifier';
import { attemptDependencyUpgrade, syncPackageToLockfile } from '../../workforce/roles/patch-engineer/dependencyUpgrade';
import { applyGatekeeperReview, type GatekeeperReviewer } from '../../workforce/roles/security-gatekeeper/gatekeeperReview';
import type { AuditRepository } from '../../core/auditRepository';
import type { RequestContext } from '../../core/context';
import { NotFoundError, ValidationError } from '../../core/errors';
import type { VaultCrypto } from '../../core/security';
import type { Clock } from '../../core/security/ports';
import { buildSecurityCodeGraph, type FleetKnowledgeGraph } from '../../engine/code-graph';
import type { FleetGraphService } from '../../platform/fleet/fleetGraph.service';
import {
  ENGAGEMENT_ROUNDS_PER_RUN,
  MAX_ENGAGEMENT_ROUNDS_PER_FINDING,
  type ExposureReport,
  type FindingStatus,
  type VerificationCheckId,
} from '../../contracts/incident';
import type { Campaign, FindingCandidate } from '../../contracts/campaign';
import { resolveContainedPath } from '../../engine/guardrails/pathContainment';
import { createSecretRedactor } from '../../engine/guardrails/secretRedactor';
import type { SandboxExecutor } from '../../engine/sandbox/dockerSandbox';
import {
  bindSandboxToTargetBuilder,
  type TargetSandboxImageBuilder,
} from '../../engine/sandbox/targetImageBuilder';
import { bestEffortCostTelemetry, wrapSandboxWithCostRecorder, type CostTelemetry } from '../../integrations/llm/costRecorder';
import type { WorkerModelResolver } from '../../integrations/llm/modelRegistry';
import { computeCommittedDiffSha256 } from '../../platform/targets/findingWorktreeResolver';
import { decryptTargetDotEnv, withMaterializedTargetEnvFile } from '../../platform/targets/targetEnvVault';
import type { SecurityTargetsRepository } from '../../platform/targets/targets.repository';
import type { CapabilityGrantRepository } from '../../platform/workers/capabilityGrant.repository';
import { ensureCoreWorker } from '../../platform/workers/coreWorkers';
import type { WorkerService } from '../../platform/workers/workers.service';
import type { IncidentRecord, SecurityFindingRecord } from '../incident/incidents.repository';
import { removeFindingWorktree } from '../../platform/targets/targetRegistry';
import type { CampaignRepository } from '../../workforce/harness/campaign/campaign.repository';
import type { CampaignBlackboardRepository } from '../../workforce/harness/campaign/campaignBlackboard';
import type { JudgePatchInput } from '../campaign/targetCampaign';
import { prepareAuditWorkspace, type AuditWorkspace, type PrepareAuditWorkspaceInput } from '../signals/audit/audits.service';
import { withPatchedSystemScope } from './patchJudgeScope';
import type { SystemsService } from '../../platform/systems/systems.service';
import type { IncidentService } from '../incident/incidents.service';
import { gitToplevel, prepareFindingWorktree } from './findingWorktree';
import type { IncidentBlackboard } from '../../workforce/harness/engagement/incidentBlackboard';
import type { IncidentPipelineStep } from './incidentPipeline';

const BRANCH_PREFIX = 'antflow/fix-';
const WORKTREE_DIR_REGEX = /^[A-Za-z0-9_-]{1,140}$/;
const COMMIT_IDENTITY = [
  '-c',
  'user.name=AntFlow Blue Team',
  '-c',
  'user.email=blue-team@antflow.invalid',
  '-c',
  'commit.gpgsign=false',
];
const MAX_PARALLEL_FINDINGS = 2;

export interface EngagementStepDeps {
  workers: WorkerService;
  targets: SecurityTargetsRepository;
  capabilityGrantRepository: CapabilityGrantRepository;
  auditRepository: AuditRepository;
  clock: Clock;
  resolveWorkerModel: WorkerModelResolver;
  collectOrgSecrets?: (orgId: string) => Promise<string[]>;
  sandbox: SandboxExecutor;
  targetImageBuilder?: TargetSandboxImageBuilder;
  vaultCrypto?: VaultCrypto;
  targetsRoot: string;
  worktreesRoot: string;
  /** Per-finding cap override (defaults to ENGAGEMENT_LIMITS.FINDING_TIMEOUT_MS). */
  findingTimeoutMs?: number;
  /** Autonomy policy (level 2) lookup for the ChangeClassifier step; P2 always returns null. */
  autonomyPolicies: AutonomyPolicyReader;
  /** Optional LLM & sandbox telemetry recorder (T9); best-effort, never fails the step. */
  costRecorder?: CostTelemetry;
  /** Security Gatekeeper advisory review of verified patches; it can only lower autonomy (D4). */
  gatekeeper?: GatekeeperReviewer;
  fleetGraphService?: Pick<FleetGraphService, 'getFleetGraph'>;
  fleetGraphProvider?: (orgId: string) => Promise<FleetKnowledgeGraph> | FleetKnowledgeGraph;
  /** Org-approved skill versions served by Blue's `load_skill` (design §10.2). */
  skillVersions?: Pick<SkillVersionsRepository, 'latestApproved'>;
  /** The judge-confirmed candidate and its campaign (frozen system membership, §14.11 invariant 4). */
  campaigns: Pick<CampaignRepository, 'get'>;
  blackboard: Pick<CampaignBlackboardRepository, 'listCandidates'>;
  /** Design §9 step 2: one arbiter-judge `patch` session on a fresh system (targetCampaign.judgePatch). */
  judgePatch: (input: JudgePatchInput) => Promise<JudgeSessionOutcome>;
  /** Fleet links of the finding's system, for the judge instance's aliases (§14.4). */
  systems?: Pick<SystemsService, 'get'>;
  /** Seam for tests; production checks the other members out in throwaway git worktrees. */
  prepareMemberWorkspace?: (input: PrepareAuditWorkspaceInput) => AuditWorkspace;
  /** Self-improvement trigger (design §9 / §10.2): the judge ruled a Blue patch `not_fixed`. Fire-and-forget. */
  onJudgeBypass?: (
    ctx: RequestContext,
    input: { targetId: string; accountableHumanId: string; ref: string; vulnClass: string; findingTitle: string; judgeSessionId: string; diff: string },
  ) => void;
}

function lines(output: string): string[] {
  return output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
}

/**
 * Commits each Blue round on the finding branch so the candidate is a real commit whose
 * `computeCommittedDiffSha256` is what the Trust Gate and the publisher later compare against.
 * Git commands are scoped to the target's directory inside the worktree.
 */
async function createGitCandidateWorkspace(input: {
  worktreePath: string;
  appRoot: string;
  baseBranch: string;
  findingKey: string;
  /** Runs after every discard/reset (restores gitignored state such as node_modules). */
  afterReset?: () => void;
}): Promise<CandidateWorkspace> {
  const { worktreePath, appRoot, baseBranch } = input;
  if (!/^[A-Za-z0-9._/-]{1,200}$/.test(baseBranch) || baseBranch.startsWith('-')) {
    throw new ValidationError('Invalid base branch');
  }
  const baseSha = (await gitExec(worktreePath, ['merge-base', `refs/heads/${baseBranch}`, 'HEAD'])).trim();
  if (!/^[a-f0-9]{40,64}$/.test(baseSha)) throw new ValidationError('Could not resolve merge-base');

  const discard = async (): Promise<void> => {
    await gitExec(appRoot, ['checkout', '--', '.']);
    await gitExec(appRoot, ['clean', '-fd', '--', '.']);
    input.afterReset?.();
  };

  return {
    async commitRound(round) {
      const status = await gitExec(appRoot, ['status', '--porcelain', '--', '.']);
      if (lines(status).length === 0) return null;
      await gitExec(appRoot, ['add', '-A', '--', '.']);
      await gitExec(appRoot, [
        ...COMMIT_IDENTITY,
        'commit',
        '--no-verify',
        '-m',
        `fix(${input.findingKey}): engagement round ${round} candidate`,
      ]);
      const sha = (await gitExec(worktreePath, ['rev-parse', 'HEAD'])).trim();
      if (!/^[a-f0-9]{40,64}$/.test(sha)) throw new ValidationError('Could not resolve the candidate commit');
      return { commitSha: sha };
    },
    diffSha256: () => computeCommittedDiffSha256(worktreePath, baseBranch),
    async changedFiles() {
      return lines(await gitExec(appRoot, ['diff', '--name-only', '--relative', baseSha, 'HEAD']));
    },
    async modifiedExistingTests() {
      // --no-renames: a renamed test shows up as a deletion of the pre-existing path.
      const touched = lines(
        await gitExec(appRoot, ['diff', '--name-only', '--relative', '--no-renames', '--diff-filter=MDT', baseSha, 'HEAD']),
      );
      return touched.filter((file) => isTestFilePath(file));
    },
    discardUncommitted: discard,
    async resetTo(commitSha) {
      const targetSha = commitSha ?? baseSha;
      if (!/^[a-f0-9]{40,64}$/.test(targetSha)) throw new ValidationError('Invalid reset target');
      await gitExec(worktreePath, ['reset', '--hard', targetSha]);
      await discard();
    },
  };
}

function resolveFindingWorktree(worktreesRoot: string, branchName: string | null): string {
  if (!branchName?.startsWith(BRANCH_PREFIX)) throw new ValidationError('Finding branch is not an AntFlow fix branch');
  const dirName = branchName.slice(BRANCH_PREFIX.length);
  if (!WORKTREE_DIR_REGEX.test(dirName)) throw new ValidationError('Invalid finding worktree name');
  try {
    return resolveContainedPath(worktreesRoot, dirName, { mustExist: true, allowRoot: false });
  } catch {
    throw new NotFoundError('Finding worktree not found (it may have been cleaned up)');
  }
}

function createRecorder(
  incidents: IncidentService,
  ctx: RequestContext,
  incidentId: string,
  finding: SecurityFindingRecord,
): EngagementRecorder {
  return {
    emit: (eventType, payload) => incidents.emitEvent(ctx, incidentId, eventType, payload),
    async recordRound(entry) {
      await incidents.recordRound(ctx, incidentId, finding.id, {
        ...entry,
        variantsTried: entry.variantsTried ?? 0,
        winningVariantIds: entry.winningVariantIds ?? [],
        oracleRetries: 0,
      });
    },
  };
}

function resolveCurrentPackageVersion(
  appRoot: string,
  packageName: string,
  exposure: ExposureReport,
): string | null {
  if (!exposure.package || exposure.package === packageName) {
    return exposure.resolvedVersion;
  }
  try {
    const lockPath = resolveContainedPath(appRoot, 'package-lock.json', { mustExist: true, allowRoot: false });
    const lock = JSON.parse(readFileSync(lockPath, 'utf-8')) as {
      packages?: Record<string, { version?: unknown }>;
      dependencies?: Record<string, { version?: unknown }>;
    };
    const pkgEntry = lock.packages?.[`node_modules/${packageName}`];
    if (pkgEntry && typeof pkgEntry.version === 'string') return pkgEntry.version;
    const depEntry = lock.dependencies?.[packageName];
    if (depEntry && typeof depEntry.version === 'string') return depEntry.version;
  } catch {
    // Fall back to returning null below when lockfile isn't readable.
  }
  return null;
}

const OPEN_ROUND_STATUSES: ReadonlySet<string> = new Set(['blue_patching', 'oracle_check', 'red_reattack']);

const roundNumberOf = (round: ContextPackRoundInput): number => round.roundNumber ?? round.round ?? 0;

/**
 * First round number of the next engagement run, or null when another run of
 * ENGAGEMENT_ROUNDS_PER_RUN would pass MAX_ENGAGEMENT_ROUNDS_PER_FINDING.
 */
export function nextRunFirstRound(rounds: readonly ContextPackRoundInput[]): number | null {
  const roundsSoFar = Math.max(0, ...rounds.map(roundNumberOf));
  return roundsSoFar + ENGAGEMENT_ROUNDS_PER_RUN > MAX_ENGAGEMENT_ROUNDS_PER_FINDING ? null : roundsSoFar + 1;
}

/** Closes every round a previous (or the current, interrupted) run left open as `abandoned`. */
async function abandonOpenRounds(tracked: ReturnType<typeof createTrackedRecorder>): Promise<void> {
  for (const round of tracked.getRounds()) {
    if (OPEN_ROUND_STATUSES.has(round.status)) {
      await tracked.recorder.recordRound({ roundNumber: roundNumberOf(round), status: 'abandoned' });
    }
  }
}

function createTrackedRecorder(
  incidents: IncidentService,
  ctx: RequestContext,
  incidentId: string,
  finding: SecurityFindingRecord,
  initialRounds: readonly ContextPackRoundInput[],
): { recorder: EngagementRecorder; getRounds: () => readonly ContextPackRoundInput[] } {
  const base = createRecorder(incidents, ctx, incidentId, finding);
  const tracked: ContextPackRoundInput[] = [...initialRounds];
  return {
    recorder: {
      emit: base.emit,
      async recordRound(entry) {
        await base.recordRound(entry);
        const existingIdx = tracked.findIndex((r) => (r.roundNumber ?? r.round) === entry.roundNumber);
        const nextEntry: ContextPackRoundInput = {
          roundNumber: entry.roundNumber,
          status: entry.status,
          phase1Passed: entry.phase1Passed ?? (existingIdx >= 0 ? tracked[existingIdx]!.phase1Passed : null),
          variantsTried: entry.variantsTried ?? (existingIdx >= 0 ? tracked[existingIdx]!.variantsTried : 0),
          winningVariantIds:
            entry.winningVariantIds ?? (existingIdx >= 0 ? tracked[existingIdx]!.winningVariantIds : []),
        };
        if (existingIdx >= 0) tracked[existingIdx] = nextEntry;
        else tracked.push(nextEntry);
      },
    },
    getRounds: () => tracked,
  };
}

/**
 * Findings the engagement loop picks up: fresh `confirmed` ones, plus `escalated` ones. An incident
 * only re-enters `contained_remediating` from `escalated` through a human re-run, and that re-run
 * must actually give Blue another try; otherwise the incident sits in `contained_remediating` with
 * nothing to do. Verified, published, merged and rejected findings are never re-engaged.
 */
export function findingsToEngage<T extends { status: FindingStatus }>(findings: readonly T[]): T[] {
  return findings.filter((finding) => finding.status === 'confirmed' || finding.status === 'escalated');
}

interface ConfirmedClaim {
  candidate: FindingCandidate;
  campaign: Campaign;
}

/** The judge-confirmed candidate the incident was opened for (Flow A/B) or confirmed by (Flow C). */
async function loadConfirmedClaim(deps: EngagementStepDeps, orgId: string, incident: IncidentRecord): Promise<ConfirmedClaim | null> {
  const ref = incident.detail.campaignCandidate;
  if (!ref) return null;
  const candidate = (await deps.blackboard.listCandidates(orgId, ref.campaignId)).find(
    (c) => c.id === ref.candidateId && c.status === 'confirmed',
  );
  if (!candidate) return null;
  return { candidate, campaign: await deps.campaigns.get(orgId, ref.campaignId) };
}

const RELOCATED = Symbol('relocated');

/**
 * Pipeline step "engagement" (design §9), between contain and rollout: runs the Red <-> Blue loop
 * for every confirmed finding. First `root-cause-analyst` names the member to fix (`fixTargetId`,
 * §14.8); a finding whose fix belongs in another member's repo gets its worktree there and is
 * engaged in a second pass. Each candidate is verified by the fix repo's tests, an arbiter-judge
 * `patch` session on a fresh system and the integrity check (report stored, TRUST_GATE_RESULT
 * emitted); only a `verified` report moves the finding to `verified`. Any escalated finding moves
 * the incident to `escalated`, so the rollout and publish steps never run for it.
 */
export function createEngagementStep(deps: EngagementStepDeps): IncidentPipelineStep {
  return {
    name: 'engagement',
    appliesTo: ['contained_remediating'],
    async run({ ctx, incident, incidents }) {
      const detail = await incidents.get(ctx, incident.id);
      const pending = findingsToEngage(detail.findings);
      if (pending.length === 0) return { kind: 'continue' };
      const claim = await loadConfirmedClaim(deps, ctx.orgId, detail.incident);
      if (!claim) {
        return {
          kind: 'terminal',
          status: 'escalated',
          reason: 'No judge-confirmed campaign candidate on this incident; the patch cannot be judged (design §9)',
        };
      }
      const confirmed: ConfirmedClaim = claim;
      // A system that can no longer be derived falls back to no links (token-matched aliases only).
      const systemLinksOf = async (systemId: string | null) =>
        systemId && deps.systems ? (await deps.systems.get(ctx.orgId, systemId).catch(() => null))?.links ?? [] : [];
      const repoOf = (finding: SecurityFindingRecord) => finding.fixTargetId ?? incident.targetId;
      // Pass 1 on the entry repo; selection may relocate findings to another member's repo.
      const first = await engageTarget(incident.targetId, pending.filter((f) => repoOf(f) === incident.targetId), true);
      const escalations = [...first.escalations];
      const later = (await incidents.get(ctx, incident.id)).findings.filter(
        (f) => findingsToEngage([f]).length > 0 && repoOf(f) !== incident.targetId,
      );
      for (const targetId of [...new Set(later.map(repoOf))]) {
        const pass = await engageTarget(targetId, later.filter((f) => repoOf(f) === targetId), false);
        escalations.push(...pass.escalations);
      }
      if (escalations.length > 0) {
        return { kind: 'terminal', status: 'escalated', reason: escalations.join('; ').slice(0, 1000) };
      }
      return { kind: 'continue' };

      async function engageTarget(
        targetId: string,
        findings: readonly SecurityFindingRecord[],
        allowSelection: boolean,
      ): Promise<{ escalations: string[] }> {
      if (findings.length === 0) return { escalations: [] };
      const fresh = await incidents.get(ctx, incident.id);
      const pending = fresh.findings.filter((f) => findings.some((x) => x.id === f.id));
      const { winningExploits } = fresh.incident.detail;
      const subject = resolveExploitSubject(fresh.incident);
      // Lockfile sync, the deterministic upgrade and the ChangeClassifier's package all need an npm
      // advisory; a hypothesis finding (no package) skips them.
      const advisory = subject.kind === 'advisory' ? subject : null;
      const npmPackage = subjectNpmPackage(subject);

      const target = await deps.targets.getByTargetId(ctx.orgId, targetId);
      if (!target) throw new NotFoundError(`Target '${targetId}' is not registered`);
      const { manifest } = target;
      const targetRoot = resolveContainedPath(deps.targetsRoot, targetId, { mustExist: true, allowRoot: false });
      const subPath = path.relative(gitToplevel(targetRoot), realpathSync(targetRoot));
      const orgSecrets = deps.collectOrgSecrets ? await deps.collectOrgSecrets(ctx.orgId) : [];
      const telemetry = bestEffortCostTelemetry(deps.costRecorder);
      const targetSandbox = bindSandboxToTargetBuilder(
        deps.sandbox,
        deps.targetImageBuilder,
        manifest,
        targetRoot,
      );
      const encryptedEnv = deps.vaultCrypto
        ? await deps.targets.getEncryptedEnv(ctx.orgId, targetId)
        : null;
      const vaultedEnv = deps.vaultCrypto ? decryptTargetDotEnv(deps.vaultCrypto, encryptedEnv) : null;
      // Sandbox cost per role (I5): each agent / gate gets its own recorded executor.
      const sandboxFor = (role: string): SandboxExecutor =>
        wrapSandboxWithCostRecorder(targetSandbox, telemetry, ctx, incident.id, role);
      const verificationSandbox = sandboxFor('patch-verification');
      const lockfileRelPath =
        manifest.dependencyManifests.find((m) => m.ecosystem === 'npm')?.lockfilePath ?? 'package-lock.json';
      const baseModulesDir = path.join(targetRoot, 'node_modules');

      return withMaterializedTargetEnvFile(
        {
          orgId: ctx.orgId,
          targetId,
          targetRoot,
          fallbackEnvFile: manifest.runtime.envFile,
          worktreesRoot: deps.worktreesRoot,
          targetsRepo: deps.targets,
          vaultCrypto: deps.vaultCrypto,
        },
        async (envFilePath) => {
          // The round-0 exploit carries real test-principal headers (substituted at confirmation);
          // they are redacted out of every Blue/Red prompt, tool result, event and audit payload.
          const envMap = envFilePath ? parseDotEnvText(readFileSync(envFilePath, 'utf-8')).envMap : {};
          const principals = resolveTestPrincipals(manifest, envMap);
          const principalSecrets = [...principals.values()].flatMap((p) => Object.values(p.headers));
          const redactor = createSecretRedactor([...orgSecrets, ...principalSecrets]);
          const runtime: ScenarioRuntime = {
            startCommand: manifest.runtime.startCommand,
            healthUrl: manifest.runtime.healthUrl,
            envFilePath,
          };

          // Pre-ensure core engagement workers before launching concurrent finding loops.
          await ensureCoreWorker(deps.workers, ctx, 'patch-engineer', incident.accountableHumanId, {
            workspaceRoot: deps.worktreesRoot,
          });
          await ensureCoreWorker(deps.workers, ctx, 'red-team-verifier', incident.accountableHumanId, {
            workspaceRoot: deps.worktreesRoot,
          });

          // Serialize shared incident DB mutations across concurrent findings while keeping LLM/git/sandbox work parallel.
          let incidentWriteQueue: Promise<void> = Promise.resolve();
          const serializeIncidentOp = <T>(op: () => Promise<T>): Promise<T> => {
            const next = incidentWriteQueue.then(op, op);
            incidentWriteQueue = next.then(
              () => undefined,
              () => undefined,
            );
            return next;
          };
          const serializedIncidents: IncidentService = {
            ...incidents,
            transitionFinding: (c, incId, fId, to, opts) =>
              serializeIncidentOp(() => incidents.transitionFinding(c, incId, fId, to, opts)),
            recordRound: (c, incId, fId, input) =>
              serializeIncidentOp(() => incidents.recordRound(c, incId, fId, input)),
            patchDetail: (c, incId, partial) =>
              serializeIncidentOp(() => incidents.patchDetail(c, incId, partial)),
            emitEvent: (c, incId, eventType, payload) =>
              serializeIncidentOp(() => incidents.emitEvent(c, incId, eventType, payload)),
            recordTrustReport: (c, report) =>
              serializeIncidentOp(() => incidents.recordTrustReport(c, report)),
            setFindingFixTarget: (c, incId, fId, input) =>
              serializeIncidentOp(() => incidents.setFindingFixTarget(c, incId, fId, input)),
          };

          const poolAbort = new AbortController();
          const processOneFinding = async (finding: (typeof pending)[number]): Promise<string | null | typeof RELOCATED> => {
            const firstRound = nextRunFirstRound(finding.rounds);
            if (firstRound === null) {
              // Re-runs are exhausted: the finding stays escalated with the human, nothing is spent.
              return `${finding.findingKey}: Red/Blue round ceiling of ${MAX_ENGAGEMENT_ROUNDS_PER_FINDING} reached; a human must take over`;
            }
            const original = (winningExploits ?? []).find(
              (win) => win.findingId === finding.findingKey && win.round === 0,
            );
            if (!finding.oracle) throw new ValidationError(`Finding ${finding.findingKey} has no frozen oracle`);
            if (!original) throw new ValidationError(`Finding ${finding.findingKey} has no round-0 exploit`);
            const oracle = finding.oracle;

            const worktreePath = resolveFindingWorktree(deps.worktreesRoot, finding.branchName);
            const appRoot = subPath ? path.join(worktreePath, subPath) : worktreePath;
            // node_modules is gitignored: after any reset, and before any grading, the advisory package
            // installed in the worktree must be exactly what the committed lockfile pins (fail closed).
            const syncAdvisoryPackage = (): void => {
              if (!npmPackage) return;
              syncPackageToLockfile({
                appRoot,
                packageName: npmPackage,
                lockfileRelPath,
                baseModulesDir,
                offlinePackageCache: manifest.offlinePackageCache,
              });
            };
            const workspace = await createGitCandidateWorkspace({
              worktreePath,
              appRoot,
              baseBranch: manifest.baseBranch,
              findingKey: finding.findingKey,
              afterReset: syncAdvisoryPackage,
            });

            const codeGraph = buildSecurityCodeGraph({
              workspaceRoot: appRoot,
              targetId,
              auditScope: 'full_service',
              ...(manifest.sourceRoots ? { sourceRoots: manifest.sourceRoots } : {}),
              envFile: manifest.runtime.envFile,
              ...(vaultedEnv ? { envOverrides: vaultedEnv.envMap } : {}),
            });
            const trackedRecorder = createTrackedRecorder(
              serializedIncidents,
              ctx,
              incident.id,
              finding,
              finding.rounds,
            );
            const blackboard: IncidentBlackboard = {
              incidentId: incident.id,
              findingId: finding.id,
              findingKey: finding.findingKey,
              subject,
              beforeGraph: codeGraph,
            };
            const agentRuntime: EngagementAgentRuntime = {
              ctx,
              incidentId: incident.id,
              sessionId: incident.sessionId,
              targetId,
              appRoot,
              baseBranch: manifest.baseBranch,
              findingId: finding.id,
              findingKey: finding.findingKey,
              subject,
              codeGraph,
              ...(manifest.sourceRoots ? { sourceRoots: manifest.sourceRoots } : {}),
              envFile: manifest.runtime.envFile,
              ...(vaultedEnv ? { envOverrides: vaultedEnv.envMap } : {}),
              scenarioRuntime: runtime,
              blackboard,
              getRounds: trackedRecorder.getRounds,
              sandboxFor,
              costRecorder: telemetry,
              envFilePath,
              testCommand: manifest.runtime.testCommand,
              principals,
              redactor,
              abortSignal: poolAbort.signal,
            };

            // Design §14.8: root-cause-analyst names the member whose code must change, once per finding.
            if (allowSelection && finding.fixTargetId === null) {
              const members =
                confirmed.campaign.members.length > 0
                  ? confirmed.campaign.members.map((m) => ({ targetId: m.targetId, exposure: m.exposure }))
                  : [{ targetId, exposure: 'public' as const }];
              const proposal = await proposeFixTarget({
                deps,
                runtime: agentRuntime,
                accountableHumanId: incident.accountableHumanId,
                findingKey: finding.findingKey,
                members,
                entryServiceId: finding.entryServiceId ?? targetId,
                context: buildBlueContext({ subject, winningExploits: [original.exploit] }),
              });
              await serializedIncidents.emitEvent(ctx, incident.id, 'NODE_STARTED', {
                step: 'engagement',
                findingId: finding.id,
                agent: 'root-cause-analyst',
                fixTargetId: proposal.fixTargetId,
                proposedBy: proposal.proposedBy,
                rationale: proposal.rationale.slice(0, 600),
              });
              if (proposal.fixTargetId !== targetId) {
                // Blue patches one repo per finding: move the fix branch into the fix target's repo.
                const fixTarget = await deps.targets.getByTargetId(ctx.orgId, proposal.fixTargetId);
                if (!fixTarget) throw new NotFoundError(`Fix target '${proposal.fixTargetId}' is not registered`);
                const fixRoot = resolveContainedPath(deps.targetsRoot, proposal.fixTargetId, { mustExist: true, allowRoot: false });
                removeFindingWorktree(gitToplevel(targetRoot), {
                  findingId: finding.findingKey,
                  sessionShort: '',
                  branchName: finding.branchName!,
                  worktreePath,
                });
                const moved = prepareFindingWorktree(deps, incident.id, finding.findingKey, fixRoot, fixTarget.manifest.baseBranch);
                await serializedIncidents.setFindingFixTarget(ctx, incident.id, finding.id, {
                  fixTargetId: proposal.fixTargetId,
                  branchName: moved.worktree.branchName,
                });
                return RELOCATED;
              }
              await serializedIncidents.setFindingFixTarget(ctx, incident.id, finding.id, {
                fixTargetId: targetId,
                branchName: finding.branchName!,
              });
            }

            await serializedIncidents.transitionFinding(ctx, incident.id, finding.id, 'engaging', {
              reason: 'Red/Blue engagement started',
            });
            await serializedIncidents.emitEvent(ctx, incident.id, 'NODE_STARTED', { step: 'engagement', findingId: finding.id, fixTargetId: targetId });

            const verificationRepo = await createGitVerificationRepo({ worktreePath, appRoot, baseBranch: manifest.baseBranch });
            // Only the loop's verdict, failed check ids and the judge's verdict word leave this closure.
            type VerifiedRun = { diffSha256: string; judgeSessionId: string; verifiedOn: PatchJudgeRuling['verifiedOn'] };
            let verifiedRun: VerifiedRun | null = null;
            const verifier: PatchVerifier = {
              async verify({ commitSha, diffSha256, redScenarios, declaredChangeKind }) {
                try {
                  syncAdvisoryPackage();
                } catch (error) {
                  // Fail closed: never grade a candidate whose installed dependency differs from its lockfile.
                  if (error instanceof ValidationError) {
                    verifiedRun = null;
                    return { verdict: 'rejected', failedChecks: ['tests'], judgeVerdict: null };
                  }
                  throw error;
                }
                const policy = await deps.autonomyPolicies.findActiveForTarget(ctx.orgId, targetId, deps.clock.now().toISOString());
                const run = await runPatchVerification({
                  finding: { incidentId: incident.id, findingId: finding.id },
                  commitSha,
                  diffSha256,
                  manifest,
                  sandbox: verificationSandbox,
                  appRoot,
                  envFilePath,
                  redactor,
                  repo: verificationRepo,
                  clock: deps.clock,
                  judge: async () => {
                    let verifiedOn: Array<{ targetId: string; commitSha: string | null; patched: boolean }> = [];
                    const outcome = await withPatchedSystemScope(
                      {
                        ctx,
                        campaign: confirmed.campaign,
                        patched: { targetId, appRoot },
                        targets: deps.targets,
                        targetsRoot: deps.targetsRoot,
                        worktreesRoot: deps.worktreesRoot,
                        prepare: deps.prepareMemberWorkspace ?? prepareAuditWorkspace,
                        links: await systemLinksOf(confirmed.campaign.systemId),
                      },
                      (scope) => {
                        verifiedOn = scope.system.members.map((m) => ({
                          targetId: m.target.targetId,
                          commitSha: m.target.targetId === targetId ? commitSha : m.commitSha,
                          patched: m.target.targetId === targetId,
                        }));
                        return deps.judgePatch({
                          ctx,
                          target: scope.entry.target,
                          targetRoot: scope.entry.targetRoot,
                          appRoot: scope.entry.appRoot,
                          system: scope.system,
                          billingIncidentId: incident.id,
                          accountableHumanId: incident.accountableHumanId,
                          incidentId: incident.id,
                          sessionId: incident.sessionId,
                          findingId: finding.id,
                          systemId: scope.systemId,
                          candidate: confirmed.candidate,
                          patchedTargetId: targetId,
                          extraPocs: redScenarios,
                        });
                      },
                    );
                    return { sessionId: outcome.sessionId, verdict: outcome.verdict, reasoning: outcome.reasoning, verifiedOn };
                  },
                  classification: {
                    advisoryPackage: npmPackage,
                    declaredChangeKind: declaredChangeKind ?? null,
                    policy,
                  },
                });
                if (run.judge?.verdict === 'not_fixed' && deps.onJudgeBypass) {
                  const bypassedDiff = await gitExec(appRoot, ['diff', '--relative', `refs/heads/${manifest.baseBranch}...${commitSha}`]).catch(() => '');
                  deps.onJudgeBypass(ctx, {
                    targetId,
                    accountableHumanId: incident.accountableHumanId,
                    ref: `${finding.id}:${diffSha256.slice(0, 12)}`,
                    vulnClass: finding.vulnClass,
                    findingTitle: finding.title,
                    judgeSessionId: run.judge.sessionId,
                    diff: bypassedDiff,
                  });
                }
                // Gatekeeper reviews only verified patches, before the report is persisted. Its verdict
                // can move level 2 to level 3, never the reverse, and never touches the verdict.
                let report = run.report;
                if (run.verdict === 'verified' && deps.gatekeeper) {
                  const diff = await gitExec(appRoot, ['diff', '--relative', `refs/heads/${manifest.baseBranch}...${commitSha}`]).catch(() => '');
                  const review = await deps.gatekeeper.review(ctx, {
                    incidentId: incident.id,
                    findingId: finding.id,
                    findingTitle: finding.title,
                    vulnClass: finding.vulnClass,
                    targetId,
                    ...(manifest.sourceRoots ? { sourceRoots: manifest.sourceRoots } : {}),
                    envFile: manifest.runtime.envFile,
                    ...(vaultedEnv ? { envOverrides: vaultedEnv.envMap } : {}),
                    worktreePath: appRoot,
                    accountableHumanId: incident.accountableHumanId,
                    diff,
                    report,
                  });
                  report = applyGatekeeperReview(report, review);
                }
                // Stores the report (incl. change class + autonomy level) and emits TRUST_GATE_RESULT and CHANGE_CLASSIFIED.
                await serializedIncidents.recordTrustReport(ctx, report);
                verifiedRun =
                  run.verdict === 'verified' && run.judge
                    ? { diffSha256: run.report.diffSha256, judgeSessionId: run.judge.sessionId, verifiedOn: run.judge.verifiedOn }
                    : null;
                return {
                  verdict: run.verdict,
                  failedChecks: [...new Set(run.checks.filter((c) => !c.passed).map((c) => c.id as VerificationCheckId))],
                  judgeVerdict: run.judge?.verdict ?? null,
                };
              },
            };
            const engagementFinding: EngagementFinding = {
              incidentId: incident.id,
              findingId: finding.id,
              findingKey: finding.findingKey,
              vulnClass: finding.vulnClass,
              subject,
              originalExploit: original.exploit,
            };
            const currentDepVersion =
              advisory && npmPackage ? resolveCurrentPackageVersion(appRoot, npmPackage, advisory.exposure) : null;
            const attemptUpgrade =
              advisory && npmPackage && manifest.offlinePackageCache && currentDepVersion
                ? () =>
                    attemptDependencyUpgrade({
                      appRoot,
                      advisory: advisory.digest,
                      manifest,
                      currentVersion: currentDepVersion,
                      workspace,
                      baseModulesDir,
                      redactor,
                    })
                : undefined;

            // A human re-run of an escalated finding continues after the rounds already on record.
            await abandonOpenRounds(trackedRecorder);

            let outcome: Awaited<ReturnType<typeof runEngagement>>;
            try {
              outcome = await runEngagement(engagementFinding, {
                blue: createBlueTeam(deps, agentRuntime, incident.accountableHumanId),
                red: createPatchBreaker(deps, agentRuntime, incident.accountableHumanId),
                workspace,
                recorder: trackedRecorder.recorder,
                verifier,
                clock: deps.clock,
                attemptUpgrade,
                limits: deps.findingTimeoutMs !== undefined ? { timeoutMs: deps.findingTimeoutMs } : undefined,
                firstRound,
              });
            } catch (error) {
              // Never leave the finding stuck in `engaging`: escalate it (redacted reason), then rethrow
              // so the pipeline applies its usual error handling to the incident (-> `failed`, spec §2.4 #10).
              const message = error instanceof Error ? error.message : 'Unknown engagement error';
              try {
                await abandonOpenRounds(trackedRecorder);
              } catch {
                // Best effort; escalating the finding below matters more.
              }
              try {
                await serializedIncidents.transitionFinding(ctx, incident.id, finding.id, 'escalated', {
                  reason: redactor.redact(`Engagement aborted: ${message}`).slice(0, 1000),
                });
              } catch {
                // Best effort; the original error is what matters.
              }
              throw error;
            }

            const verified = verifiedRun as VerifiedRun | null;
            if (outcome.outcome === 'candidate_ready' && verified && verified.diffSha256 === outcome.diffSha256) {
              // Only a `verified` report moves the finding on; the publisher re-checks it and the judge session per diff.
              await serializedIncidents.transitionFinding(ctx, incident.id, finding.id, 'verified', {
                reason: `Fix repo tests passed and arbiter-judge session ${verified.judgeSessionId} ruled the patch fixed`,
                diffSha256: outcome.diffSha256,
                finalVerification: {
                  findingId: finding.id,
                  diffSha256: outcome.diffSha256,
                  testCommandPassed: true,
                  existingTestsUnmodified: true,
                  judgeSessionId: verified.judgeSessionId,
                  judgeVerdict: 'fixed',
                  verifiedOn: verified.verifiedOn,
                },
              });
              return null;
            }
            const reason = redactor
              .redact(outcome.outcome === 'escalated' ? outcome.reason : 'Candidate has no verified report for its diff')
              .slice(0, 1000);
            await abandonOpenRounds(trackedRecorder);
            await serializedIncidents.transitionFinding(ctx, incident.id, finding.id, 'escalated', { reason });
            return `${finding.findingKey}: ${reason}`;
          };

          const poolSize = Math.min(MAX_PARALLEL_FINDINGS, pending.length);
          const outcomesByIndex = new Array<string | null | typeof RELOCATED>(pending.length).fill(null);
          let nextIndex = 0;
          const runWorker = async () => {
            try {
              while (!poolAbort.signal.aborted) {
                const idx = nextIndex;
                if (idx >= pending.length) return;
                nextIndex += 1;
                outcomesByIndex[idx] = await processOneFinding(pending[idx]!);
              }
            } catch (error) {
              poolAbort.abort();
              throw error;
            }
          };
          const settled = await Promise.allSettled(Array.from({ length: poolSize }, () => runWorker()));
          const rejected = settled.find((item): item is PromiseRejectedResult => item.status === 'rejected');
          if (rejected) throw rejected.reason;

          return { escalations: outcomesByIndex.filter((item): item is string => typeof item === 'string') };
        },
      );
      }
    },
  };
}
