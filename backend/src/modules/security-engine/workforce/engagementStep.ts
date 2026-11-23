import { execFile } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { generateText, hasToolCall, stepCountIs, tool } from 'ai';
import { z } from 'zod';
import { NotFoundError, ValidationError } from '../../../core/errors';
import type { Clock } from '../../../core/security/ports';
import type { IncidentPipelineStep } from '../../../jobs/incidentPipeline';
import type { AuditRepository } from '../../../repositories/auditRepository';
import type { CapabilityGrantRepository } from '../../../repositories/capabilityGrantRepository';
import type { RequestContext } from '../../../repositories/types';
import type { SecurityFindingRecord } from '../../incidents/incidents.repository';
import type { IncidentService } from '../../incidents/incidents.service';
import type { SecurityTargetsRepository } from '../../incidents/securityTargets.repository';
import { computeCommittedDiffSha256 } from '../../integrations/github/findingWorktreeResolver';
import type { WorkerService } from '../../workers/workers.service';
import { buildSecurityCodeGraph } from '../code-graph';
import {
  changeClassSchema,
  remediationPlanSchema,
  variantScenarioSchema,
  type VariantScenario,
} from '../contracts/incident';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../guardrails/dataBoundary';
import { resolveContainedPath } from '../guardrails/pathContainment';
import { buildSafeChildEnv, createSecretRedactor, type SecretRedactor } from '../guardrails/secretRedactor';
import type { WorkerModelResolver } from '../llm/modelRegistry';
import type { AutonomyPolicyReader } from '../remediation/changeClassifier';
import type { SandboxExecutor } from '../sandbox/dockerSandbox';
import { GIT_SAFE_ARGS } from '../targets/targetRegistry';
import { createSecurityTools, isTestFilePath } from '../tools/tools';
import { evaluateWithFrozenOracle, type ScenarioRuntime } from './arbiter';
import { ensureCoreWorker, requireCoreProfile } from './coreWorkers';
import { DAG_LIMITS } from './dagCompiler';
import {
  runEngagement,
  type BlueAgent,
  type CandidateVerifier,
  type CandidateWorkspace,
  type EngagementFinding,
  type EngagementRecorder,
  type RedAgent,
  type ScenarioEvaluator,
} from './engagementLoop';
import { gitToplevel } from './exploitStep';
import { createGitTrustGateRepo, runTrustGate } from './trustGate';
import { compileSystemPrompt, encodeRuntimeBindingRef, type CoreWorkerSlug } from './workerProfiles';

const run = promisify(execFile);
const BRANCH_PREFIX = 'antflow/fix-';
const WORKTREE_DIR_REGEX = /^[A-Za-z0-9_-]{1,140}$/;
const MAX_STEPS = DAG_LIMITS.MAX_TOOL_STEPS_PER_AGENT_NODE;
const COMMIT_IDENTITY = ['-c', 'user.name=AntFlow Blue Team', '-c', 'user.email=blue-team@antflow.invalid', '-c', 'commit.gpgsign=false'];

export interface EngagementStepDeps {
  workers: WorkerService;
  targets: SecurityTargetsRepository;
  capabilityGrantRepository: CapabilityGrantRepository;
  auditRepository: AuditRepository;
  clock: Clock;
  resolveWorkerModel: WorkerModelResolver;
  collectOrgSecrets?: (orgId: string) => Promise<string[]>;
  sandbox: SandboxExecutor;
  fixturesRoot: string;
  worktreesRoot: string;
  /** Per-finding cap override (defaults to ENGAGEMENT_LIMITS.FINDING_TIMEOUT_MS). */
  findingTimeoutMs?: number;
  /** Autonomy policy (level 2) lookup for the ChangeClassifier step; P2 always returns null. */
  autonomyPolicies: AutonomyPolicyReader;
}

// ---------------------------------------------------------------------------
// Git-backed candidate workspace
// ---------------------------------------------------------------------------

async function git(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await run('git', [...GIT_SAFE_ARGS, ...args], {
    cwd,
    env: buildSafeChildEnv(),
    timeout: 15_000,
    maxBuffer: 16 * 1024 * 1024,
    encoding: 'utf8',
  });
  return stdout;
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
}): Promise<CandidateWorkspace> {
  const { worktreePath, appRoot, baseBranch } = input;
  if (!/^[A-Za-z0-9._/-]{1,200}$/.test(baseBranch) || baseBranch.startsWith('-')) {
    throw new ValidationError('Invalid base branch');
  }
  const baseSha = (await git(worktreePath, ['merge-base', `refs/heads/${baseBranch}`, 'HEAD'])).trim();
  if (!/^[a-f0-9]{40,64}$/.test(baseSha)) throw new ValidationError('Could not resolve merge-base');

  const discard = async (): Promise<void> => {
    await git(appRoot, ['checkout', '--', '.']);
    await git(appRoot, ['clean', '-fd', '--', '.']);
  };

  return {
    async commitRound(round) {
      const status = await git(appRoot, ['status', '--porcelain', '--', '.']);
      if (lines(status).length === 0) return null;
      await git(appRoot, ['add', '-A', '--', '.']);
      await git(appRoot, [
        ...COMMIT_IDENTITY,
        'commit',
        '--no-verify',
        '-m',
        `fix(${input.findingKey}): engagement round ${round} candidate`,
      ]);
      const sha = (await git(worktreePath, ['rev-parse', 'HEAD'])).trim();
      if (!/^[a-f0-9]{40,64}$/.test(sha)) throw new ValidationError('Could not resolve the candidate commit');
      return { commitSha: sha };
    },
    diffSha256: () => computeCommittedDiffSha256(worktreePath, baseBranch),
    async changedFiles() {
      return lines(await git(appRoot, ['diff', '--name-only', '--relative', baseSha, 'HEAD']));
    },
    async modifiedExistingTests() {
      // --no-renames: a renamed test shows up as a deletion of the pre-existing path.
      const touched = lines(
        await git(appRoot, ['diff', '--name-only', '--relative', '--no-renames', '--diff-filter=MDT', baseSha, 'HEAD']),
      );
      return touched.filter((file) => isTestFilePath(file));
    },
    discardUncommitted: discard,
    async resetTo(commitSha) {
      const targetSha = commitSha ?? baseSha;
      if (!/^[a-f0-9]{40,64}$/.test(targetSha)) throw new ValidationError('Invalid reset target');
      await git(worktreePath, ['reset', '--hard', targetSha]);
      await discard();
    },
  };
}

// ---------------------------------------------------------------------------
// LLM agents (Blue / Red) — outputs are ground-truthed from real tool CALL + RESULT pairs
// ---------------------------------------------------------------------------

interface StepLike {
  toolCalls: readonly unknown[];
  toolResults: readonly unknown[];
}
interface CallLike {
  toolCallId: string;
  toolName: string;
  input: unknown;
}
interface ResultLike {
  toolCallId: string;
  toolName: string;
  output: unknown;
  isError?: boolean;
}

function successfulCalls(steps: readonly StepLike[], toolName: string): Array<{ input: unknown; output: unknown }> {
  const calls = steps.flatMap((step) => step.toolCalls as readonly CallLike[]);
  const results = steps.flatMap((step) => step.toolResults as readonly ResultLike[]);
  return calls
    .filter((call) => call.toolName === toolName)
    .flatMap((call) => {
      const result = results.find((candidate) => candidate.toolCallId === call.toolCallId);
      return result && !result.isError ? [{ input: call.input, output: result.output }] : [];
    });
}

function isBudgetError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
}

const blueSubmissionSchema = z.object({
  strategy: remediationPlanSchema.shape.strategy,
  targetVersion: z.string().trim().min(1).max(100).optional(),
  filesToChange: z.array(z.string().trim().min(1).max(300)).min(1).max(20),
  risks: z.array(z.string().trim().min(1).max(500)).max(20),
  /** Self-declared; recorded only. The ChangeClassifier decides deterministically. */
  changeKind: changeClassSchema,
});
const unpatchableSchema = z.object({ reason: z.string().trim().min(1).max(1000) });
const applyPatchInputSchema = z.object({ findingId: z.string(), unifiedDiff: z.string() });
const submitVariantsCallSchema = z.object({
  findingId: z.string(),
  round: z.number(),
  variants: z.array(z.unknown()),
});
const submitVariantsResultSchema = z.object({ accepted: z.array(z.string()) });

interface AgentRuntime {
  ctx: RequestContext;
  incidentId: string;
  sessionId: string;
  targetId: string;
  appRoot: string;
  findingKey: string;
  envFilePath?: string;
  redactor: SecretRedactor;
}

async function buildAgentTools(deps: EngagementStepDeps, runtime: AgentRuntime, workerId: string) {
  return createSecurityTools({
    orgId: runtime.ctx.orgId,
    workerId,
    sessionId: runtime.sessionId,
    workspaceRoot: runtime.appRoot,
    codeGraph: buildSecurityCodeGraph({
      workspaceRoot: runtime.appRoot,
      targetId: runtime.targetId,
      auditScope: 'full_service',
    }),
    capabilityGrantRepository: deps.capabilityGrantRepository,
    auditRepository: deps.auditRepository,
    clock: deps.clock,
    sandboxExecutor: deps.sandbox,
    secretRedactor: runtime.redactor,
    sandboxEnvFilePath: runtime.envFilePath,
    findingWorktrees: new Map([[runtime.findingKey, runtime.appRoot]]),
  });
}

async function systemPromptFor(
  deps: EngagementStepDeps,
  runtime: AgentRuntime,
  slug: CoreWorkerSlug,
  accountableHumanId: string,
) {
  const profile = requireCoreProfile(slug);
  const worker = await ensureCoreWorker(deps.workers, runtime.ctx, slug, accountableHumanId, {
    workspaceRoot: deps.worktreesRoot,
  });
  const resolved = await deps.resolveWorkerModel(runtime.ctx.orgId, worker.runtimeBindingRef);
  const systemPrompt = compileSystemPrompt({
    displayName: profile.displayName,
    roleTitle: profile.roleTitle,
    jd: profile.jd,
    runtimeBindingRef: worker.runtimeBindingRef ?? encodeRuntimeBindingRef({ skillPacks: profile.skillPacks }),
  });
  return { worker, resolved, systemPrompt };
}

function createBlueAgent(deps: EngagementStepDeps, runtime: AgentRuntime, accountableHumanId: string): BlueAgent {
  return {
    async patch({ findingKey, round, context, timeoutMs }) {
      const { worker, resolved, systemPrompt } = await systemPromptFor(deps, runtime, 'patch-engineer', accountableHumanId);
      const tools = {
        ...(await buildAgentTools(deps, runtime, worker.id)),
        submit_remediation_plan: tool({
          description:
            'After apply_worktree_patch succeeded, submit your RemediationPlan and your own changeKind guess (stateless/stateful). Call exactly once.',
          inputSchema: blueSubmissionSchema,
          execute: async (input) => input,
        }),
        report_unpatchable: tool({
          description: 'Call instead if the finding cannot be fixed safely without human design input.',
          inputSchema: unpatchableSchema,
          execute: async (input) => input,
        }),
      };
      const prompt = [
        UNTRUSTED_DATA_INSTRUCTION,
        `Engagement round ${round} for finding "${findingKey}". The request sequences below still exploit the app ` +
          'according to the frozen impact check. Fix the root cause so that none of them (nor variants of them) works; ' +
          'do not just blocklist these literal payloads.' +
          (context.trustGateFeedback
            ? ' Your previous candidate held against Red but was REJECTED by independent verification gates ' +
              '(see trustGateFeedback); fix the root cause more generally, keep the app healthy and the diff in scope.'
            : ''),
        encodeUntrustedData('blue_context', context),
        `Use read_file_slice / search_code to read the code, then call apply_worktree_patch with findingId "${findingKey}" ` +
          `and a minimal unified diff (paths relative to the app root; at most ${context.constraints.maxFilesChanged} files and ` +
          `${context.constraints.maxLinesChanged} changed lines). Add a NEW regression test file; never edit an existing test. ` +
          'Then call submit_remediation_plan once. If you cannot patch safely, call report_unpatchable.',
      ].join('\n\n');

      let steps: readonly StepLike[];
      try {
        const result = await generateText({
          ...resolved.callSettings,
          model: resolved.model,
          instructions: systemPrompt,
          prompt,
          tools,
          stopWhen: [stepCountIs(MAX_STEPS), hasToolCall('submit_remediation_plan'), hasToolCall('report_unpatchable')],
          timeout: { totalMs: timeoutMs },
        });
        steps = result.steps as readonly StepLike[];
      } catch (error) {
        if (isBudgetError(error)) return { kind: 'no_patch', reason: 'Blue ran out of time' };
        throw error;
      }

      const unpatchable = successfulCalls(steps, 'report_unpatchable')
        .map((call) => unpatchableSchema.safeParse(call.output))
        .find((parsed) => parsed.success);
      // Free text from the model: redact before it reaches events, audit or incident state.
      if (unpatchable?.success) return { kind: 'unpatchable', reason: runtime.redactor.redact(unpatchable.data.reason) };

      const applied = successfulCalls(steps, 'apply_worktree_patch').some((call) => {
        const parsed = applyPatchInputSchema.safeParse(call.input);
        return parsed.success && parsed.data.findingId === findingKey;
      });
      const submissions = successfulCalls(steps, 'submit_remediation_plan')
        .map((call) => blueSubmissionSchema.safeParse(call.output))
        .flatMap((parsed) => (parsed.success ? [parsed.data] : []));
      const submission = submissions[submissions.length - 1];
      if (!applied) return { kind: 'no_patch', reason: 'No successful apply_worktree_patch call this round' };
      if (!submission) return { kind: 'no_patch', reason: 'No RemediationPlan was submitted this round' };

      const { changeKind, ...planFields } = submission;
      // Model free text (risks, file names, version): redact before events, round records or audit.
      const plan = remediationPlanSchema.parse(
        runtime.redactor.redactObject({ findingId: findingKey, round, ...planFields }),
      );
      return { kind: 'patched', plan, declaredChangeKind: changeKind };
    },
  };
}

function createRedAgent(deps: EngagementStepDeps, runtime: AgentRuntime, accountableHumanId: string): RedAgent {
  return {
    async variants({ findingKey, round, context, timeoutMs }) {
      const { worker, resolved, systemPrompt } = await systemPromptFor(deps, runtime, 'red-team-verifier', accountableHumanId);
      const tools = await buildAgentTools(deps, runtime, worker.id);
      const prompt = [
        UNTRUSTED_DATA_INSTRUCTION,
        `Engagement round ${round} for finding "${findingKey}". Blue has patched the files listed in patchedFilesList. ` +
          'The public variants below are replayed automatically, as are deterministic mutations of earlier exploits; ' +
          'propose NEW delivery variants that might bypass the patch.',
        encodeUntrustedData('red_context', context),
        `Read the patched code with read_file_slice, then call submit_variants ONCE with findingId "${findingKey}", ` +
          `round ${round}, up to 8 variants and NO impactCheck (it is frozen).`,
      ].join('\n\n');

      let steps: readonly StepLike[];
      try {
        const result = await generateText({
          ...resolved.callSettings,
          model: resolved.model,
          instructions: systemPrompt,
          prompt,
          tools,
          stopWhen: [stepCountIs(MAX_STEPS), hasToolCall('submit_variants')],
          timeout: { totalMs: timeoutMs },
        });
        steps = result.steps as readonly StepLike[];
      } catch (error) {
        // Red's LLM tier is optional: the deterministic tier still runs.
        if (isBudgetError(error)) return [];
        throw error;
      }

      const variants: VariantScenario[] = [];
      for (const call of successfulCalls(steps, 'submit_variants')) {
        const input = submitVariantsCallSchema.safeParse(call.input);
        const output = submitVariantsResultSchema.safeParse(call.output);
        if (!input.success || !output.success) continue;
        if (input.data.findingId !== findingKey || input.data.round !== round) continue;
        for (const raw of input.data.variants) {
          const parsed = variantScenarioSchema.safeParse(raw);
          if (parsed.success && output.data.accepted.includes(parsed.data.id)) variants.push(parsed.data);
        }
      }
      return variants;
    },
  };
}

// ---------------------------------------------------------------------------
// Pipeline step
// ---------------------------------------------------------------------------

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
    async recordWinningExploit(win) {
      await incidents.patchDetail(ctx, incidentId, { winningExploit: win });
    },
  };
}

/**
 * Pipeline step "engagement" (B9 + Trust Gate), between exploit and publish: runs the Red <-> Blue
 * loop for every confirmed finding. A held round is graded by the Trust Gate G1-G7 (report stored,
 * TRUST_GATE_RESULT emitted); only a `verified` report moves the finding to `verified`, a rejection
 * starts the next round. Any escalated finding moves the incident to `escalated`, so the publish
 * step never runs for it.
 */
export function createEngagementStep(deps: EngagementStepDeps): IncidentPipelineStep {
  return {
    name: 'engagement',
    appliesTo: ['contained_remediating'],
    async run({ ctx, incident, incidents }) {
      const detail = await incidents.get(ctx, incident.id);
      const { digest, exposure, winningExploits } = detail.incident.detail;
      const pending = detail.findings.filter((finding) => finding.status === 'confirmed');
      if (pending.length === 0) return { kind: 'continue' };
      if (!digest) throw new ValidationError('Engagement requires an advisory digest');
      if (!exposure) throw new ValidationError('Engagement requires an exposure report');

      const target = await deps.targets.getByTargetId(ctx.orgId, incident.targetId);
      if (!target) throw new NotFoundError(`Target '${incident.targetId}' is not registered`);
      const { manifest } = target;
      const targetRoot = resolveContainedPath(deps.fixturesRoot, incident.targetId, { mustExist: true, allowRoot: false });
      const subPath = path.relative(gitToplevel(targetRoot), realpathSync(targetRoot));
      const envFile = path.join(targetRoot, manifest.runtime.envFile);
      const envFilePath = existsSync(envFile) ? envFile : undefined;
      const redactor = createSecretRedactor(deps.collectOrgSecrets ? await deps.collectOrgSecrets(ctx.orgId) : []);
      const runtime: ScenarioRuntime = {
        startCommand: manifest.runtime.startCommand,
        healthUrl: manifest.runtime.healthUrl,
        envFilePath,
      };

      const escalations: string[] = [];
      for (const finding of pending) {
        const original = (winningExploits ?? []).find(
          (win) => win.findingId === finding.findingKey && win.round === 0,
        );
        if (!finding.oracle) throw new ValidationError(`Finding ${finding.findingKey} has no frozen oracle`);
        if (!original) throw new ValidationError(`Finding ${finding.findingKey} has no round-0 exploit`);
        const oracle = finding.oracle;

        const worktreePath = resolveFindingWorktree(deps.worktreesRoot, finding.branchName);
        const appRoot = subPath ? path.join(worktreePath, subPath) : worktreePath;
        const workspace = await createGitCandidateWorkspace({
          worktreePath,
          appRoot,
          baseBranch: manifest.baseBranch,
          findingKey: finding.findingKey,
        });

        await incidents.transitionFinding(ctx, incident.id, finding.id, 'engaging', {
          reason: 'Red/Blue engagement started',
        });
        await incidents.emitEvent(ctx, incident.id, 'NODE_STARTED', { step: 'engagement', findingId: finding.id });

        const agentRuntime: AgentRuntime = {
          ctx,
          incidentId: incident.id,
          sessionId: incident.sessionId,
          targetId: incident.targetId,
          appRoot,
          findingKey: finding.findingKey,
          envFilePath,
          redactor,
        };
        const evaluate: ScenarioEvaluator = async (scenario) => {
          try {
            const result = await evaluateWithFrozenOracle({
              oracle,
              spec: JSON.parse(oracle.script) as unknown,
              requests: scenario.requests,
              runtime,
              sandbox: deps.sandbox,
              worktreePath: appRoot,
              redactor,
            });
            return { exploited: result.exploited };
          } catch (error) {
            // A candidate that cannot boot or answer is not "held": fail closed as a Red win.
            // Infrastructure errors (not ValidationError) still propagate and fail the pipeline.
            if (error instanceof ValidationError) return { exploited: true, note: error.message.slice(0, 300) };
            throw error;
          }
        };
        const gateRepo = await createGitTrustGateRepo({
          worktreePath,
          appRoot,
          baseBranch: manifest.baseBranch,
          targetId: incident.targetId,
        });
        // Only the loop's verdict + failed gate ids leave this closure; gate details stay in the report.
        let verifiedRun: { diffSha256: string; heldOutTried: number } | null = null;
        const trustGate: CandidateVerifier = {
          async verify({ commitSha, diffSha256, redScenarios, evaluateKnown, declaredChangeKind }) {
            const policy = await deps.autonomyPolicies.findActiveForTarget(
              ctx.orgId,
              incident.targetId,
              deps.clock.now().toISOString(),
            );
            const gateRun = await runTrustGate({
              finding: {
                incidentId: incident.id,
                findingId: finding.id,
                vulnClass: finding.vulnClass,
                originalExploit: original.exploit,
              },
              commitSha,
              diffSha256,
              oracle,
              manifest,
              sandbox: deps.sandbox,
              appRoot,
              envFilePath,
              redactor,
              repo: gateRepo,
              clock: deps.clock,
              redScenarios,
              evaluateKnown,
              classification: {
                advisoryPackage: digest.ecosystem === 'npm' ? digest.package : null,
                declaredChangeKind: declaredChangeKind ?? null,
                policy,
              },
            });
            // Stores the report (incl. change class + autonomy level) and emits TRUST_GATE_RESULT and
            // CHANGE_CLASSIFIED. P2 keeps the level-3 path (publisher) whatever the level says.
            await incidents.recordTrustReport(ctx, gateRun.report);
            verifiedRun =
              gateRun.verdict === 'verified' ? { diffSha256: gateRun.report.diffSha256, heldOutTried: gateRun.heldOutTried } : null;
            return {
              verdict: gateRun.verdict,
              failedGateIds: [...new Set(gateRun.gates.filter((result) => !result.passed).map((result) => result.id))],
            };
          },
        };
        const engagementFinding: EngagementFinding = {
          incidentId: incident.id,
          findingId: finding.id,
          findingKey: finding.findingKey,
          vulnClass: finding.vulnClass,
          digest,
          exposure,
          oracle,
          originalExploit: original.exploit,
        };

        let outcome: Awaited<ReturnType<typeof runEngagement>>;
        try {
          outcome = await runEngagement(engagementFinding, {
            blue: createBlueAgent(deps, agentRuntime, incident.accountableHumanId),
            red: createRedAgent(deps, agentRuntime, incident.accountableHumanId),
            evaluate,
            workspace,
            recorder: createRecorder(incidents, ctx, incident.id, finding),
            trustGate,
            clock: deps.clock,
            limits: deps.findingTimeoutMs !== undefined ? { timeoutMs: deps.findingTimeoutMs } : undefined,
          });
        } catch (error) {
          // Never leave the finding stuck in `engaging`: escalate it (redacted reason), then rethrow
          // so the pipeline applies its usual error handling to the incident (-> `failed`, spec §2.4 #10).
          const message = error instanceof Error ? error.message : 'Unknown engagement error';
          try {
            await incidents.transitionFinding(ctx, incident.id, finding.id, 'escalated', {
              reason: redactor.redact(`Engagement aborted: ${message}`).slice(0, 1000),
            });
          } catch {
            // Best effort; the original error is what matters.
          }
          throw error;
        }

        const verified = verifiedRun as { diffSha256: string; heldOutTried: number } | null;
        if (outcome.outcome === 'candidate_ready' && verified && verified.diffSha256 === outcome.diffSha256) {
          // Only a `verified` Trust Report moves the finding on; the publisher re-checks it per diff.
          await incidents.transitionFinding(ctx, incident.id, finding.id, 'verified', {
            reason: 'Trust Gate G1-G7 verified the candidate',
            diffSha256: outcome.diffSha256,
            finalVerification: {
              findingId: finding.id,
              diffSha256: outcome.diffSha256,
              hiddenVariantsTried: verified.heldOutTried,
              hiddenVariantsWon: 0,
              testCommandPassed: true,
              existingTestsUnmodified: true,
            },
          });
        } else {
          const reason = redactor
            .redact(outcome.outcome === 'escalated' ? outcome.reason : 'Candidate has no verified Trust Report for its diff')
            .slice(0, 1000);
          await incidents.transitionFinding(ctx, incident.id, finding.id, 'escalated', { reason });
          escalations.push(`${finding.findingKey}: ${reason}`);
        }
      }

      if (escalations.length > 0) {
        return { kind: 'terminal', status: 'escalated', reason: escalations.join('; ').slice(0, 1000) };
      }
      return { kind: 'continue' };
    },
  };
}
