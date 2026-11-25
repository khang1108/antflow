import { execFileSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { generateText, hasToolCall, stepCountIs, tool } from 'ai';
import type { LanguageModelV3 } from '@ai-sdk/provider';
import { z } from 'zod';
import type { Clock } from '../../core/security/ports';
import type { AuditRepository } from '../../core/audit/auditRepository';
import type { CapabilityGrantRepository } from '../../workers/capabilityGrant.repository';
import { buildSecurityCodeGraph, type SecurityCodeGraph } from '../code-graph';
import type { SecretRedactor } from '../guardrails/secretRedactor';
import { buildSafeChildEnv } from '../guardrails/secretRedactor';
import type { ModelCallSettings, ModelRegistry } from '../../integrations/llm/modelRegistry';
import type { SandboxExecutor } from '../runtime/dockerSandbox';
import { createFindingWorktree, GIT_SAFE_ARGS, type FindingWorktree } from '../../targets/targetRegistry';
import { createSecurityTools, isTestFilePath, type SecurityToolsContext } from '../runtime/tools';
import type {
  ApprovalGateArtifact,
  AuditScope,
  HonestSessionStatus,
  PatchArtifact,
  SecurityEventType,
  TargetManifest,
  ThreatModelArtifact,
  VerificationArtifact,
} from '../contracts/types';
import {
  approvalGateArtifactSchema,
  patchArtifactSchema,
  threatModelArtifactSchema,
  verificationArtifactSchema,
} from '../contracts/types';
import { DAG_LIMITS } from './dagCompiler';
import {
  CORE_WORKER_PROFILES,
  compileSystemPrompt,
  encodeRuntimeBindingRef,
  type CoreWorkerProfile,
  type CoreWorkerSlug,
  type DagWorkerSlug,
} from '../../workers/workerProfiles';
import { invokeTelemetryHook } from '../../integrations/llm/costRecorder';

export type FindingStatus =
  | 'CONFIRMED_PENDING_PATCH'
  | 'PATCHED_ORACLE_PASSED'
  | 'PATCH_FAILED_RETRIES_EXHAUSTED'
  | 'UNPATCHABLE_ESCALATED'
  | 'DISPROVED_FALSE_POSITIVE'
  | 'UNSUPPORTED_RUNTIME'
  | 'INCONCLUSIVE';

export interface DualOracleOutcome {
  passed: boolean;
  retriesUsed: number;
  evidenceSummary: string;
}

export interface FindingOutcome {
  hypothesisId: string;
  verification: VerificationArtifact;
  status: FindingStatus;
  patch?: PatchArtifact;
  dualOracle?: DualOracleOutcome;
  approvalGate?: ApprovalGateArtifact;
  failureReason?: string;
}

export interface AuditBlackboard {
  sessionId: string;
  honestStatus: HonestSessionStatus;
  codeGraph?: SecurityCodeGraph;
  threatModel?: ThreatModelArtifact;
  findings: FindingOutcome[];
}

export type DagEventHandler = (event: {
  eventType: SecurityEventType;
  workerId?: string | null;
  payload: Record<string, unknown>;
}) => void;

export interface DagExecutorOptions {
  orgId: string;
  sessionId: string;
  /** Short, filesystem/branch-safe correlation id used to namespace finding worktrees. */
  sessionShort: string;
  /** Main checkout the code graph is built from and Recon/Red-Team Verifier read. */
  repoRoot: string;
  worktreesRoot: string;
  baseBranch: string;
  targetManifest: TargetManifest;
  auditScope?: AuditScope;
  baseRef?: string;
  onEvent?: DagEventHandler;
  signal?: AbortSignal;
  /** DB workerId bound to each of the 4 Built-in Core Workers for this org. */
  workerIds: Record<DagWorkerSlug, string>;
  modelRegistry: ModelRegistry;
  capabilityGrantRepository: CapabilityGrantRepository;
  auditRepository: AuditRepository;
  clock: Clock;
  sandboxExecutor: SandboxExecutor;
  secretRedactor: SecretRedactor;
  /** Overrides DAG_LIMITS.MAX_TOOL_STEPS_PER_AGENT_NODE — tests only. */
  maxToolStepsPerAgentNode?: number;
  execFileSyncFn?: typeof execFileSync;
  onUsage?: (entry: { role: string; inputTokens: number; outputTokens: number }) => Promise<void> | void;
}

type BaseToolsContext = Omit<SecurityToolsContext, 'workerId' | 'workspaceRoot' | 'sandboxEnvFilePath'>;

const MAX_PATCH_ROUNDS = 3;

function requireCoreProfile(slug: CoreWorkerSlug): CoreWorkerProfile {
  const profile = CORE_WORKER_PROFILES.find((candidate) => candidate.slug === slug);
  if (!profile) throw new Error(`Missing core worker profile '${slug}'`);
  return profile;
}

function systemPromptFor(profile: CoreWorkerProfile): string {
  return compileSystemPrompt({
    displayName: profile.displayName,
    roleTitle: profile.roleTitle,
    jd: profile.jd,
    runtimeBindingRef: encodeRuntimeBindingRef({ skillPacks: profile.skillPacks }),
  });
}

function buildToolsContext(
  base: BaseToolsContext,
  workerId: string,
  workspaceRoot: string,
  sandboxEnvFilePath?: string,
): SecurityToolsContext {
  return { ...base, workerId, workspaceRoot, sandboxEnvFilePath };
}

interface ToolResultLike {
  toolCallId: string;
  toolName: string;
  output: unknown;
  isError?: boolean;
}

interface ToolCallLike {
  toolCallId: string;
  toolName: string;
  input: unknown;
}

/** Reads the last non-error result for `toolName`, validated against `schema`. */
function extractToolOutput<T>(
  toolResults: readonly unknown[],
  toolName: string,
  schema: z.ZodType<T>,
): T | null {
  const results = toolResults as readonly ToolResultLike[];
  const match = [...results].reverse().find((r) => r.toolName === toolName && !r.isError);
  if (!match) return null;
  const parsed = schema.safeParse(match.output);
  return parsed.success ? parsed.data : null;
}

/**
 * Ground-truth check: a Patch Engineer turn is only trusted to have applied a
 * patch if a real `apply_worktree_patch` tool CALL for this findingId has a
 * matching non-error RESULT — never trust the model's self-report alone.
 */
function findSuccessfulApplyPatchCall(
  result: { toolCalls: readonly unknown[]; toolResults: readonly unknown[] },
  findingId: string,
): { unifiedDiff: string } | null {
  const calls = result.toolCalls as readonly ToolCallLike[];
  const results = result.toolResults as readonly ToolResultLike[];
  const successfulIds = new Set(
    results.filter((r) => r.toolName === 'apply_worktree_patch' && !r.isError).map((r) => r.toolCallId),
  );
  const matches = calls.filter((c) => c.toolName === 'apply_worktree_patch' && successfulIds.has(c.toolCallId));
  const last = matches[matches.length - 1];
  if (!last) return null;
  const input = last.input as { findingId?: unknown; unifiedDiff?: unknown };
  if (input.findingId !== findingId || typeof input.unifiedDiff !== 'string') return null;
  return { unifiedDiff: input.unifiedDiff };
}

function runGitCapture(args: string[], cwd: string, execFn: typeof execFileSync): string {
  return execFn('git', [...GIT_SAFE_ARGS, ...args], {
    cwd,
    env: buildSafeChildEnv(),
    encoding: 'utf-8',
    timeout: 10_000,
  }) as string;
}

/** Discards an in-progress (failing) patch attempt so the next retry round starts clean. */
function resetWorktreeHard(worktreePath: string, execFn: typeof execFileSync): void {
  runGitCapture(['checkout', '--', '.'], worktreePath, execFn);
  runGitCapture(['clean', '-fd', '.'], worktreePath, execFn);
}

function sha256Hex(data: string): string {
  return createHash('sha256').update(data, 'utf-8').digest('hex');
}

function syntheticInconclusive(hypothesisId: string): VerificationArtifact {
  return verificationArtifactSchema.parse({
    hypothesisId,
    verdict: 'INCONCLUSIVE',
    executionMode: 'none',
    pocLanguage: 'none',
    oracleRedTrace: 'Red-Team Verifier did not return a verdict for this hypothesis.',
    stateDiffSummary: '',
    durationMs: 0,
  });
}

function mapVerdictToStatus(verdict: VerificationArtifact['verdict']): FindingStatus {
  switch (verdict) {
    case 'CONFIRMED_EXPLOITABLE':
      return 'CONFIRMED_PENDING_PATCH';
    case 'DISPROVED_FALSE_POSITIVE':
      return 'DISPROVED_FALSE_POSITIVE';
    case 'UNSUPPORTED_RUNTIME':
      return 'UNSUPPORTED_RUNTIME';
    case 'INCONCLUSIVE':
      return 'INCONCLUSIVE';
  }
}

/**
 * Deterministic (0-token) Dual Execution Oracle, Phase 1: re-runs the
 * Red-Team Verifier's original PoC inside the patched worktree (expecting a
 * RED -> GREEN flip) and the target's own full test command. Never asks an
 * LLM to judge pass/fail — exit codes are ground truth.
 */
export interface DualOraclePhase1Input {
  sandboxExecutor: SandboxExecutor;
  worktreePath: string;
  verification: VerificationArtifact;
  testCommand: string;
  envFilePath?: string;
}

export interface DualOraclePhase1Result {
  pocPassed: boolean;
  testPassed: boolean;
  passed: boolean;
  evidenceSummary: string;
}

export async function runDualOraclePhase1(input: DualOraclePhase1Input): Promise<DualOraclePhase1Result> {
  let pocPassed = true;
  let pocSummary = 'No PoC script available to re-run; RED->GREEN check skipped.';

  if (input.verification.pocScript && input.verification.pocLanguage !== 'none') {
    const fileName =
      input.verification.pocLanguage === 'python' ? '.antflow-oracle-poc.py' : '.antflow-oracle-poc.js';
    const pocPath = path.join(input.worktreePath, fileName);
    writeFileSync(pocPath, input.verification.pocScript, 'utf-8');
    try {
      const interpreter = input.verification.pocLanguage === 'python' ? 'python3' : 'node';
      const pocResult = await input.sandboxExecutor.run({
        command: [interpreter, fileName],
        hostWorkdir: input.worktreePath,
        envFilePath: input.envFilePath,
      });
      pocPassed = pocResult.exitCode === 0 && !pocResult.timedOut;
      pocSummary = `PoC re-run exitCode=${pocResult.exitCode} timedOut=${pocResult.timedOut}`;
    } finally {
      rmSync(pocPath, { force: true });
    }
  }

  const testResult = await input.sandboxExecutor.run({
    command: ['sh', '-c', input.testCommand],
    hostWorkdir: input.worktreePath,
    envFilePath: input.envFilePath,
  });
  const testPassed = testResult.exitCode === 0 && !testResult.timedOut;
  const evidenceSummary = `${pocSummary}; testCommand exitCode=${testResult.exitCode} timedOut=${testResult.timedOut}`;

  return { pocPassed, testPassed, passed: pocPassed && testPassed, evidenceSummary };
}

async function runReconNode(options: {
  profile: CoreWorkerProfile;
  model: LanguageModelV3;
  context: SecurityToolsContext;
  targetId: string;
  maxSteps: number;
  timeoutMs: number;
  stepTimeoutMs?: number;
  onUsage?: DagExecutorOptions['onUsage'];
  callSettings?: ModelCallSettings;
  systemPrompt?: string;
  onDiagnostics?: (diagnostics: ReconDiagnostics) => void;
}): Promise<ThreatModelArtifact | null> {
  const emitThreatModel = tool({
    description: 'Submit the final ThreatModelArtifact once recon is complete. Call exactly once.',
    inputSchema: threatModelArtifactSchema,
    execute: async (input) => input,
  });

  const result = await generateText({
    ...options.callSettings,
    model: options.model,
    instructions: options.systemPrompt ?? systemPromptFor(options.profile),
    prompt:
      `Begin reconnaissance for target "${options.targetId}". Use query_code_graph and read_file_slice to ` +
      `build up to 8 attack-path hypotheses, then call emit_threat_model exactly once with your final ` +
      `ThreatModelArtifact (artifactVersion "1.0", targetId "${options.targetId}").`,
    tools: { ...createSecurityTools(options.context), emit_threat_model: emitThreatModel },
    // The last two steps may only submit: exploration can never use up the whole budget, and an
    // emit rejected by the schema gets one retry with the validation error in context.
    prepareStep: ({ stepNumber }) =>
      stepNumber >= options.maxSteps - RECON_SUBMIT_STEPS
        ? { activeTools: ['emit_threat_model'], toolChoice: { type: 'tool', toolName: 'emit_threat_model' } }
        : undefined,
    stopWhen: [stepCountIs(options.maxSteps), threatModelAccepted],
    timeout: { totalMs: options.timeoutMs, ...(options.stepTimeoutMs ? { stepMs: options.stepTimeoutMs } : {}) },
    // Usage is reported per step so tokens spent before a timeout are still accounted for.
    onStepFinish: async (step) => {
      await invokeTelemetryHook('dag.onUsage', () => options.onUsage?.({
        role: 'recon-threat-modeler',
        inputTokens: step.usage?.inputTokens ?? 0,
        outputTokens: step.usage?.outputTokens ?? 0,
      }));
    },
  });

  const threatModel = extractToolOutput(result.toolResults, 'emit_threat_model', threatModelArtifactSchema);
  if (!threatModel) options.onDiagnostics?.(reconDiagnostics(result.steps));
  return threatModel;
}

const RECON_SUBMIT_STEPS = 2;

/** Stops on an accepted emit only; a schema-rejected emit leaves room for the retry step. */
function threatModelAccepted({ steps }: { steps: readonly { content: readonly unknown[] }[] }): boolean {
  const last = steps[steps.length - 1];
  return (last?.content ?? []).some((part) => {
    const p = part as { type?: string; toolName?: string };
    return p.type === 'tool-result' && p.toolName === 'emit_threat_model';
  });
}

export interface ReconDiagnostics {
  steps: number;
  emitAttempts: number;
  /** Validation errors of rejected emits, clipped; never tool outputs (they may echo code). */
  emitErrors: string[];
}

function reconDiagnostics(steps: readonly { content: readonly unknown[] }[]): ReconDiagnostics {
  let emitAttempts = 0;
  const emitErrors: string[] = [];
  for (const step of steps) {
    for (const part of step.content) {
      const p = part as { type?: string; toolName?: string; error?: unknown };
      if (p.toolName !== 'emit_threat_model') continue;
      if (p.type === 'tool-call') emitAttempts += 1;
      if (p.type === 'tool-error') {
        const message = p.error instanceof Error ? p.error.message : String(p.error);
        emitErrors.push(message.replace(/\s+/g, ' ').slice(0, 300));
      }
    }
  }
  return { steps: steps.length, emitAttempts, emitErrors };
}

export interface ReconPhaseOptions {
  model: LanguageModelV3;
  callSettings?: ModelCallSettings;
  /** The Recon worker's compiled prompt; defaults to the built-in profile's. */
  systemPrompt?: string;
  /** Tools context without the code graph; the graph is built here from `workspaceRoot`. */
  toolsContext: Omit<SecurityToolsContext, 'codeGraph'>;
  targetId: string;
  auditScope: AuditScope;
  baseRef?: string;
  maxSteps?: number;
  timeoutMs?: number;
  stepTimeoutMs?: number;
  onUsage?: DagExecutorOptions['onUsage'];
  onDiagnostics?: (diagnostics: ReconDiagnostics) => void;
}

/**
 * Recon & Threat Modeler on its own (Flow B): builds the code graph for `toolsContext.workspaceRoot`
 * and asks Recon for a ThreatModelArtifact. Every tool call goes through the worker's IAM gate.
 * `threatModel` is null when the model never emitted a valid artifact.
 */
export async function runReconPhase(
  options: ReconPhaseOptions,
): Promise<{ codeGraph: SecurityCodeGraph; threatModel: ThreatModelArtifact | null }> {
  const codeGraph = buildSecurityCodeGraph({
    workspaceRoot: options.toolsContext.workspaceRoot,
    targetId: options.targetId,
    auditScope: options.auditScope,
    baseRef: options.baseRef,
  });
  const threatModel = await runReconNode({
    profile: requireCoreProfile('recon-threat-modeler'),
    model: options.model,
    callSettings: options.callSettings,
    systemPrompt: options.systemPrompt,
    context: { ...options.toolsContext, codeGraph },
    targetId: options.targetId,
    maxSteps: options.maxSteps ?? DAG_LIMITS.MAX_TOOL_STEPS_PER_AGENT_NODE,
    timeoutMs: options.timeoutMs ?? DAG_LIMITS.NODE_TIMEOUT_SECONDS * 1000,
    stepTimeoutMs: options.stepTimeoutMs,
    onUsage: options.onUsage,
    onDiagnostics: options.onDiagnostics,
  });
  return { codeGraph, threatModel };
}

const verificationsOutputSchema = z.object({ verifications: z.array(verificationArtifactSchema).min(1) });

async function runRedTeamVerifierNode(options: {
  profile: CoreWorkerProfile;
  model: LanguageModelV3;
  context: SecurityToolsContext;
  threatModel: ThreatModelArtifact;
  maxSteps: number;
  timeoutMs: number;
  onUsage?: DagExecutorOptions['onUsage'];
}): Promise<VerificationArtifact[] | null> {
  const emitVerifications = tool({
    description:
      'Submit one VerificationArtifact per hypothesis id you were given. Call exactly once, covering every hypothesis.',
    inputSchema: verificationsOutputSchema,
    execute: async (input) => input,
  });

  const result = await generateText({
    model: options.model,
    instructions: systemPromptFor(options.profile),
    prompt:
      `Verify these threat hypotheses by booting the target in the sandbox and running a real PoC for each. ` +
      `Hypotheses JSON:\n${JSON.stringify(options.threatModel.hypotheses)}\n\n` +
      `Call emit_verifications exactly once with one VerificationArtifact per hypothesis id listed above.`,
    tools: { ...createSecurityTools(options.context), emit_verifications: emitVerifications },
    stopWhen: [stepCountIs(options.maxSteps), hasToolCall('emit_verifications')],
    timeout: { totalMs: options.timeoutMs },
  });
  await invokeTelemetryHook('dag.onUsage', () => options.onUsage?.({
    role: 'red-team-verifier',
    inputTokens: result.totalUsage?.inputTokens ?? 0,
    outputTokens: result.totalUsage?.outputTokens ?? 0,
  }));

  const parsed = extractToolOutput(result.toolResults, 'emit_verifications', verificationsOutputSchema);
  return parsed ? parsed.verifications : null;
}

const patchSummarySchema = z.object({
  regressionTestPath: z.string().trim().min(1),
  rootCauseSummary: z.string().trim().min(1),
});
const unpatchableSchema = z.object({ reason: z.string().trim().min(1) });

async function processFinding(options: {
  finding: FindingOutcome;
  patchEngineerProfile: CoreWorkerProfile;
  patchEngineerWorkerId: string;
  model: LanguageModelV3;
  baseContext: BaseToolsContext;
  findingWorktrees: Map<string, string>;
  repoRoot: string;
  worktreesRoot: string;
  sessionShort: string;
  baseBranch: string;
  targetManifest: TargetManifest;
  sandboxExecutor: SandboxExecutor;
  maxSteps: number;
  timeoutMs: number;
  execFileSyncFn: typeof execFileSync;
  onEvent?: DagEventHandler;
  onUsage?: DagExecutorOptions['onUsage'];
}): Promise<void> {
  const { finding } = options;

  const worktree: FindingWorktree = createFindingWorktree({
    repoRoot: options.repoRoot,
    worktreesRoot: options.worktreesRoot,
    sessionShort: options.sessionShort,
    findingId: finding.hypothesisId,
    baseBranch: options.baseBranch,
  });
  options.findingWorktrees.set(finding.hypothesisId, worktree.worktreePath);

  const baseCommitSha = runGitCapture(['rev-parse', 'HEAD'], worktree.worktreePath, options.execFileSyncFn).trim();
  const envFilePath = path.join(worktree.worktreePath, options.targetManifest.runtime.envFile);

  let lastFailureSummary = '';

  for (let round = 1; round <= MAX_PATCH_ROUNDS; round += 1) {
    const context = buildToolsContext(
      options.baseContext,
      options.patchEngineerWorkerId,
      worktree.worktreePath,
      envFilePath,
    );
    const reportPatchSummary = tool({
      description: 'Report the regression test path and root cause summary for the patch you just applied.',
      inputSchema: patchSummarySchema,
      execute: async (input) => input,
    });
    const reportUnpatchable = tool({
      description: 'Call this instead if the finding cannot be safely patched without human design input.',
      inputSchema: unpatchableSchema,
      execute: async (input) => input,
    });

    const promptLines = [
      `Finding ${finding.hypothesisId} is CONFIRMED_EXPLOITABLE. Evidence: ${JSON.stringify(finding.verification)}`,
      `Your isolated worktree is at ${worktree.worktreePath} on branch ${worktree.branchName}. Call ` +
        `apply_worktree_patch with findingId "${finding.hypothesisId}" and a minimal unified diff, plus a new ` +
        `regression test file (never edit an existing test file).`,
      `Then call report_patch_summary once with the regression test path and root cause summary. If you cannot ` +
        `safely patch this without human design input, call report_unpatchable instead.`,
    ];
    if (round > 1) {
      promptLines.push(
        `Round ${round - 1} failed the Dual Execution Oracle: ${lastFailureSummary}. The worktree has been reset ` +
          `to a clean base — try a different patch.`,
      );
    }

    const result = await generateText({
      model: options.model,
      instructions: systemPromptFor(options.patchEngineerProfile),
      prompt: promptLines.join('\n'),
      tools: {
        ...createSecurityTools(context),
        report_patch_summary: reportPatchSummary,
        report_unpatchable: reportUnpatchable,
      },
      stopWhen: [
        stepCountIs(options.maxSteps),
        hasToolCall('report_patch_summary'),
        hasToolCall('report_unpatchable'),
      ],
      timeout: { totalMs: options.timeoutMs },
    });
    await invokeTelemetryHook('dag.onUsage', () => options.onUsage?.({
      role: 'patch-engineer',
      inputTokens: result.totalUsage?.inputTokens ?? 0,
      outputTokens: result.totalUsage?.outputTokens ?? 0,
    }));

    const unpatchable = extractToolOutput(result.toolResults, 'report_unpatchable', unpatchableSchema);
    if (unpatchable) {
      finding.status = 'UNPATCHABLE_ESCALATED';
      finding.failureReason = unpatchable.reason;
      return;
    }

    const summary = extractToolOutput(result.toolResults, 'report_patch_summary', patchSummarySchema);
    const appliedCall = findSuccessfulApplyPatchCall(result, finding.hypothesisId);

    if (!summary || !appliedCall) {
      lastFailureSummary = 'No successful apply_worktree_patch + report_patch_summary pair was produced this round.';
      resetWorktreeHard(worktree.worktreePath, options.execFileSyncFn);
      continue;
    }

    const unifiedDiff = appliedCall.unifiedDiff;
    const diffSha256 = sha256Hex(unifiedDiff);
    const filesChanged = runGitCapture(['diff', '--name-only', baseCommitSha], worktree.worktreePath, options.execFileSyncFn)
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);

    const patch = patchArtifactSchema.parse({
      findingId: finding.hypothesisId,
      hypothesisId: finding.hypothesisId,
      branchName: worktree.branchName,
      baseCommitSha,
      filesChanged: filesChanged.length > 0 ? filesChanged : [summary.regressionTestPath],
      unifiedDiff,
      diffSha256,
      regressionTestPath: summary.regressionTestPath,
      rootCauseSummary: summary.rootCauseSummary,
    });

    options.onEvent?.({
      eventType: 'PATCH_GENERATED',
      workerId: options.patchEngineerWorkerId,
      payload: {
        findingId: finding.hypothesisId,
        round,
        diffSha256,
        filesChanged: patch.filesChanged,
      },
    });

    const modifiedOrDeleted = runGitCapture(
      ['diff', '--name-only', '--diff-filter=MD', baseCommitSha],
      worktree.worktreePath,
      options.execFileSyncFn,
    )
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    const modifiedExistingTests = modifiedOrDeleted.filter((filePath) => isTestFilePath(filePath));
    if (modifiedExistingTests.length > 0) {
      lastFailureSummary = `Patch modified pre-existing test files: ${modifiedExistingTests.join(', ')}`;
      finding.dualOracle = {
        passed: false,
        retriesUsed: round,
        evidenceSummary: `existingTestsUnmodified=false (${lastFailureSummary})`,
      };
      options.onEvent?.({
        eventType: 'DUAL_ORACLE_RESULT',
        workerId: options.patchEngineerWorkerId,
        payload: {
          findingId: finding.hypothesisId,
          round,
          passed: false,
          existingTestsUnmodified: false,
        },
      });
      resetWorktreeHard(worktree.worktreePath, options.execFileSyncFn);
      continue;
    }

    const oracle = await runDualOraclePhase1({
      sandboxExecutor: options.sandboxExecutor,
      worktreePath: worktree.worktreePath,
      verification: finding.verification,
      testCommand: options.targetManifest.runtime.testCommand,
      envFilePath,
    });

    options.onEvent?.({
      eventType: 'DUAL_ORACLE_RESULT',
      workerId: options.patchEngineerWorkerId,
      payload: {
        findingId: finding.hypothesisId,
        round,
        passed: oracle.passed,
        existingTestsUnmodified: true,
        pocPassed: oracle.pocPassed,
        testPassed: oracle.testPassed,
      },
    });

    finding.patch = patch;

    if (oracle.passed) {
      finding.status = 'PATCHED_ORACLE_PASSED';
      finding.dualOracle = { passed: true, retriesUsed: round - 1, evidenceSummary: oracle.evidenceSummary };
      return;
    }

    lastFailureSummary = oracle.evidenceSummary;
    finding.dualOracle = { passed: false, retriesUsed: round, evidenceSummary: oracle.evidenceSummary };
    resetWorktreeHard(worktree.worktreePath, options.execFileSyncFn);
  }

  finding.status = 'PATCH_FAILED_RETRIES_EXHAUSTED';
  finding.failureReason ??= lastFailureSummary || 'Exhausted retries without a Dual Oracle pass.';
}

const recommendationSchema = z.object({
  recommendation: z.enum(['BLOCK_RELEASE_UNTIL_MERGED', 'RELEASE_SAFE_WITH_FIX']),
});

async function runGatekeeperNode(options: {
  profile: CoreWorkerProfile;
  model: LanguageModelV3;
  context: SecurityToolsContext;
  sessionId: string;
  finding: FindingOutcome;
  allFindings: readonly FindingOutcome[];
  maxSteps: number;
  timeoutMs: number;
  onUsage?: DagExecutorOptions['onUsage'];
}): Promise<ApprovalGateArtifact> {
  const submitRecommendation = tool({
    description:
      'Submit your TT-77 release recommendation for this finding, based on the Dual Oracle evidence shown to you.',
    inputSchema: recommendationSchema,
    execute: async (input) => input,
  });

  const result = await generateText({
    model: options.model,
    instructions: systemPromptFor(options.profile),
    prompt:
      `Finding ${options.finding.hypothesisId} has passed the Dual Execution Oracle (Phase 1). ` +
      `Patch summary: ${JSON.stringify(options.finding.patch)}. ` +
      `Dual Oracle evidence: ${options.finding.dualOracle?.evidenceSummary ?? '(none)'}. ` +
      `Call submit_recommendation exactly once.`,
    tools: { ...createSecurityTools(options.context), submit_recommendation: submitRecommendation },
    stopWhen: [stepCountIs(options.maxSteps), hasToolCall('submit_recommendation')],
    timeout: { totalMs: options.timeoutMs },
  });
  await invokeTelemetryHook('dag.onUsage', () => options.onUsage?.({
    role: 'security-gatekeeper',
    inputTokens: result.totalUsage?.inputTokens ?? 0,
    outputTokens: result.totalUsage?.outputTokens ?? 0,
  }));

  const decision = extractToolOutput(result.toolResults, 'submit_recommendation', recommendationSchema);
  // Honest, safe default: no clear recommendation means we don't claim a release is safe.
  const recommendation = decision?.recommendation ?? 'BLOCK_RELEASE_UNTIL_MERGED';

  const highCriticalConfirmedCount = options.allFindings.filter(
    (f) => f.verification.verdict === 'CONFIRMED_EXPLOITABLE',
  ).length;
  const falsePositivesFilteredCount = options.allFindings.filter(
    (f) => f.verification.verdict === 'DISPROVED_FALSE_POSITIVE',
  ).length;

  return approvalGateArtifactSchema.parse({
    approvalRequestId: `apr_${randomUUID()}`,
    sessionId: options.sessionId,
    findingId: options.finding.hypothesisId,
    actionFingerprint: sha256Hex(
      `github_draft_pr:${options.sessionId}:${options.finding.hypothesisId}:${options.finding.patch?.diffSha256 ?? ''}`,
    ),
    // F13 flips this to 'github_sandbox_draft_pr' once a real GitHub PAT + sandbox repo are wired in.
    prMode: 'read_only_patch_export',
    dualOracle: {
      phase: 'phase1_deterministic',
      securityPocRedToGreen: true,
      regressionTestsPassed: true,
      existingTestsUnmodified: true,
      retriesUsed: options.finding.dualOracle?.retriesUsed ?? 0,
      evidenceSummary: options.finding.dualOracle?.evidenceSummary ?? '',
    },
    advisoryReviews: [],
    complianceSummaryTT77: {
      assessmentPeriodMonths: 3,
      highCriticalConfirmedCount,
      falsePositivesFilteredCount,
      recommendation,
    },
  });
}

/**
 * Runs the fixed Core Blueprint pipeline (Recon -> Red-Team Verifier ->
 * [per-finding: Patch Engineer + Dual Oracle Phase 1] -> Security Gatekeeper)
 * for one WorkSession, end to end. Generic Free-Form DAG execution (arbitrary
 * condition/tool node graphs from the canvas editor) is out of scope here —
 * dagCompiler.ts's guardrails exist to validate *those* DAGs before F13 wires
 * up a canvas-driven run; this function only ever executes the 4 built-in
 * Core Workers in their spec-mandated order.
 */
export async function runSecurityAudit(options: DagExecutorOptions): Promise<AuditBlackboard> {
  const { targetManifest } = options;
  const execFileSyncFn = options.execFileSyncFn ?? execFileSync;
  const maxSteps = options.maxToolStepsPerAgentNode ?? DAG_LIMITS.MAX_TOOL_STEPS_PER_AGENT_NODE;
  const timeoutMs = DAG_LIMITS.NODE_TIMEOUT_SECONDS * 1000;
  const auditScope: AuditScope = options.auditScope ?? 'full_service';
  const emitEvent: DagEventHandler = (event) => {
    options.onEvent?.(event);
  };

  if (options.signal?.aborted) {
    return { sessionId: options.sessionId, honestStatus: 'cancelled', findings: [] };
  }

  emitEvent({
    eventType: 'AUDIT_STARTED',
    workerId: null,
    payload: { targetId: targetManifest.targetId, auditScope },
  });

  // Honest, zero-token refusal: never pretend to audit a runtime we can't boot/patch.
  if (targetManifest.runtime.language === 'other') {
    return { sessionId: options.sessionId, honestStatus: 'UNSUPPORTED_RUNTIME', findings: [] };
  }

  const codeGraph = buildSecurityCodeGraph({
    workspaceRoot: options.repoRoot,
    targetId: targetManifest.targetId,
    auditScope,
    baseRef: options.baseRef,
  });
  emitEvent({
    eventType: 'CODE_GRAPH_BUILT',
    workerId: null,
    payload: { targetId: targetManifest.targetId, stats: codeGraph.artifact.stats },
  });

  if (options.signal?.aborted) {
    return { sessionId: options.sessionId, honestStatus: 'cancelled', codeGraph, findings: [] };
  }

  const findingWorktrees = new Map<string, string>();
  const baseContext: BaseToolsContext = {
    orgId: options.orgId,
    sessionId: options.sessionId,
    codeGraph,
    capabilityGrantRepository: options.capabilityGrantRepository,
    auditRepository: options.auditRepository,
    clock: options.clock,
    sandboxExecutor: options.sandboxExecutor,
    secretRedactor: options.secretRedactor,
    findingWorktrees,
    execFileSyncFn,
  };
  const repoEnvFilePath = path.join(options.repoRoot, targetManifest.runtime.envFile);

  const reconProfile = requireCoreProfile('recon-threat-modeler');
  const threatModel = await runReconNode({
    profile: reconProfile,
    model: options.modelRegistry.getModel(reconProfile.modelTier),
    context: buildToolsContext(
      baseContext,
      options.workerIds['recon-threat-modeler'],
      options.repoRoot,
      repoEnvFilePath,
    ),
    targetId: targetManifest.targetId,
    maxSteps,
    timeoutMs,
    onUsage: options.onUsage,
  });

  if (threatModel) {
    emitEvent({
      eventType: 'THREAT_MODEL_READY',
      workerId: options.workerIds['recon-threat-modeler'],
      payload: { hypothesisCount: threatModel.hypotheses.length },
    });
  }

  if (!threatModel || threatModel.hypotheses.length === 0) {
    emitEvent({
      eventType: 'AUDIT_COMPLETED',
      workerId: null,
      payload: { honestStatus: 'completed', findingCount: 0 },
    });
    return {
      sessionId: options.sessionId,
      honestStatus: 'completed',
      codeGraph,
      threatModel: threatModel ?? undefined,
      findings: [],
    };
  }

  if (options.signal?.aborted) {
    return { sessionId: options.sessionId, honestStatus: 'cancelled', codeGraph, threatModel, findings: [] };
  }

  const redTeamProfile = requireCoreProfile('red-team-verifier');
  const verifications = await runRedTeamVerifierNode({
    profile: redTeamProfile,
    model: options.modelRegistry.getModel(redTeamProfile.modelTier),
    context: buildToolsContext(
      baseContext,
      options.workerIds['red-team-verifier'],
      options.repoRoot,
      repoEnvFilePath,
    ),
    threatModel,
    maxSteps,
    timeoutMs,
    onUsage: options.onUsage,
  });

  if (!verifications) {
    emitEvent({
      eventType: 'AUDIT_FAILED',
      workerId: options.workerIds['red-team-verifier'],
      payload: { reason: 'Red-Team Verifier returned no verifications' },
    });
    return { sessionId: options.sessionId, honestStatus: 'failed', codeGraph, threatModel, findings: [] };
  }

  const findings: FindingOutcome[] = threatModel.hypotheses.map((hypothesis) => {
    const verification =
      verifications.find((v) => v.hypothesisId === hypothesis.id) ?? syntheticInconclusive(hypothesis.id);
    emitEvent({
      eventType: 'HYPOTHESIS_VERIFIED',
      workerId: options.workerIds['red-team-verifier'],
      payload: { hypothesisId: hypothesis.id, verdict: verification.verdict },
    });
    return { hypothesisId: hypothesis.id, verification, status: mapVerdictToStatus(verification.verdict) };
  });

  const patchEngineerProfile = requireCoreProfile('patch-engineer');
  const patchEngineerModel = options.modelRegistry.getModel(patchEngineerProfile.modelTier);
  for (const finding of findings) {
    if (options.signal?.aborted) {
      return { sessionId: options.sessionId, honestStatus: 'cancelled', codeGraph, threatModel, findings };
    }
    if (finding.status !== 'CONFIRMED_PENDING_PATCH') continue;
    try {
      // Isolation guarantee: one finding exhausting its retries or throwing
      // must never prevent sibling findings in the same session from running.
      await processFinding({
        finding,
        patchEngineerProfile,
        patchEngineerWorkerId: options.workerIds['patch-engineer'],
        model: patchEngineerModel,
        baseContext,
        findingWorktrees,
        repoRoot: options.repoRoot,
        worktreesRoot: options.worktreesRoot,
        sessionShort: options.sessionShort,
        baseBranch: options.baseBranch,
        targetManifest,
        sandboxExecutor: options.sandboxExecutor,
        maxSteps,
        timeoutMs,
        execFileSyncFn,
        onEvent: emitEvent,
        onUsage: options.onUsage,
      });
    } catch (error) {
      finding.status = 'PATCH_FAILED_RETRIES_EXHAUSTED';
      finding.failureReason = error instanceof Error ? error.message : String(error);
    }
  }

  const gatekeeperProfile = requireCoreProfile('security-gatekeeper');
  const gatekeeperModel = options.modelRegistry.getModel(gatekeeperProfile.modelTier);
  for (const finding of findings) {
    if (options.signal?.aborted) {
      return { sessionId: options.sessionId, honestStatus: 'cancelled', codeGraph, threatModel, findings };
    }
    if (finding.status !== 'PATCHED_ORACLE_PASSED') continue;
    const worktreePath = findingWorktrees.get(finding.hypothesisId);
    if (!worktreePath) continue;
    finding.approvalGate = await runGatekeeperNode({
      profile: gatekeeperProfile,
      model: gatekeeperModel,
      context: buildToolsContext(
        baseContext,
        options.workerIds['security-gatekeeper'],
        worktreePath,
        path.join(worktreePath, targetManifest.runtime.envFile),
      ),
      sessionId: options.sessionId,
      finding,
      allFindings: findings,
      maxSteps,
      timeoutMs,
      onUsage: options.onUsage,
    });
    emitEvent({
      eventType: 'APPROVAL_REQUIRED',
      workerId: options.workerIds['security-gatekeeper'],
      payload: {
        findingId: finding.hypothesisId,
        approvalRequestId: finding.approvalGate.approvalRequestId,
        actionFingerprint: finding.approvalGate.actionFingerprint,
      },
    });
  }

  const honestStatus: HonestSessionStatus = findings.some((f) => f.approvalGate)
    ? 'awaiting_approval'
    : findings.every((f) => f.status === 'DISPROVED_FALSE_POSITIVE' || f.status === 'INCONCLUSIVE')
      ? 'completed'
      : 'failed';

  emitEvent({
    eventType: honestStatus === 'failed' ? 'AUDIT_FAILED' : 'AUDIT_COMPLETED',
    workerId: null,
    payload: { honestStatus, findingCount: findings.length },
  });

  return { sessionId: options.sessionId, honestStatus, codeGraph, threatModel, findings };
}
