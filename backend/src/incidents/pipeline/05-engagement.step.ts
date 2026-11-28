import { execFile } from 'node:child_process';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { tool } from 'ai';
import * as ts from 'typescript';
import { z } from 'zod';
import { NotFoundError, ValidationError } from '../../core/errors';
import type { Clock } from '../../core/security/ports';
import type { VaultCrypto } from '../../core/security';
import type { IncidentPipelineStep } from './incidentPipeline';
import type { AuditRepository } from '../../core/audit/auditRepository';
import type { CapabilityGrantRepository } from '../../workers/capabilityGrant.repository';
import type { RequestContext } from '../../core/context';
import type { SecurityFindingRecord } from '../incidents.repository';
import type { IncidentService } from '../incidents.service';
import type { SecurityTargetsRepository } from '../../targets/targets.repository';
import { computeCommittedDiffSha256 } from '../../targets/findingWorktreeResolver';
import type { WorkerService } from '../../workers/workers.service';
import {
  buildSecurityCodeGraph,
  querySecurityCodeGraph,
  type FleetKnowledgeGraph,
  type RouteInputField,
  type SecurityCodeGraph,
} from '../../engine/code-graph';
import type { FleetGraphService } from '../../engine/code-graph/fleetGraph.service';
import {
  changeClassSchema,
  remediationPlanSchema,
  trustGateIdSchema,
  variantScenarioSchema,
  ENGAGEMENT_ROUNDS_PER_RUN,
  MAX_ENGAGEMENT_ROUNDS_PER_FINDING,
  type FindingStatus,
  type ExposureReport,
  type VariantScenario,
} from '../../engine/contracts/incident';
import { encodeUntrustedData, UNTRUSTED_DATA_INSTRUCTION } from '../../engine/guardrails/dataBoundary';
import { resolveContainedPath } from '../../engine/guardrails/pathContainment';
import { buildSafeChildEnv, createSecretRedactor, type SecretRedactor } from '../../engine/guardrails/secretRedactor';
import { bestEffortCostTelemetry, wrapSandboxWithCostRecorder, type BestEffortCostTelemetry, type CostTelemetry } from '../../integrations/llm/costRecorder';
import type { WorkerModelResolver } from '../../integrations/llm/modelRegistry';
import type { AutonomyPolicyReader } from '../../engine/adversarial/remediation/changeClassifier';
import { buildContextPack, type ContextPack, type ContextPackRoundInput } from '../../engine/adversarial/remediation/contextPack';
import { resolveExploitSubject, subjectNpmPackage, type ExploitSubject } from '../../engine/adversarial/exploitSubject';
import { attemptDependencyUpgrade, syncPackageToLockfile } from '../../engine/adversarial/remediation/dependencyUpgrade';
import { runWorkerLoop, type FsmRuntimeSnapshot } from '../../engine/runtime/agentHarness';
import type { SandboxExecutor } from '../../engine/runtime/dockerSandbox';
import { GIT_SAFE_ARGS } from '../../targets/targetRegistry';
import { createSecurityTools, isTestFilePath } from '../../engine/runtime/tools';
import { evaluateWithFrozenOracle, probeSandboxHttp, type ScenarioRuntime } from '../../engine/adversarial/arbiter';
import { ensureCoreWorker, requireCoreProfile } from '../../workers/coreWorkers';
import { DAG_LIMITS } from '../../engine/audit-dag/dagCompiler';
import {
  runEngagement,
  type BlueAgent,
  type CandidateVerifier,
  type CandidateWorkspace,
  type EngagementFinding,
  type EngagementRecorder,
  type RedAgent,
  type ScenarioEvaluator,
} from '../../engine/adversarial/engagementLoop';
import {
  applyLeafOnlyUpdate,
  createSurfaceAttackTree,
  renderPttPromptView,
  selectNextBreadthTask,
} from '../../engine/adversarial/pttAttackTree';
import {
  classifyPipelineError,
  extractSemanticAstDiff,
  projectForRed,
  type IncidentBlackboard,
  type SemanticAstDiff,
} from './incidentBlackboard';
import { gitToplevel } from './03-exploit.step';
import { applyGatekeeperReview, type GatekeeperReviewer } from '../../engine/adversarial/gatekeeperReview';
import {
  createGitTrustGateRepo,
  runTrustGate,
  type BlindFieldSchemaHint,
  type BlindRouteSchemaHints,
} from '../../engine/adversarial/trustGate';
import {
  bindSandboxToTargetBuilder,
  type TargetSandboxImageBuilder,
} from '../../engine/runtime/targetImageBuilder';
import { decryptTargetDotEnv, withMaterializedTargetEnvFile } from '../../targets/targetEnvVault';
import { compileSystemPrompt, encodeRuntimeBindingRef, type CoreWorkerSlug } from '../../workers/workerProfiles';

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
  targetImageBuilder?: TargetSandboxImageBuilder;
  vaultCrypto?: VaultCrypto;
  fixturesRoot: string;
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
  /** Runs after every discard/reset (restores gitignored state such as node_modules). */
  afterReset?: () => void;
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
    input.afterReset?.();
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

const MAX_PARALLEL_FINDINGS = 2;
const LOCAL_VERIFY_DEADLOCK_CAP = 2;

const BLUE_READ_TOOLS = [
  'get_context_pack',
  'query_code_graph',
  'list_repo_tree',
  'search_code',
  'read_file_slice',
  'load_skill',
] as const;

const BLUE_PATCH_AND_VERIFY_TOOLS = [
  ...BLUE_READ_TOOLS,
  'edit_file_block',
  'write_new_file',
  'apply_worktree_patch',
  'run_in_sandbox',
  'sandbox_http_probe',
  'report_unpatchable',
  'submit_remediation_plan',
] as const;

const RED_ANALYZE_TOOLS = [
  'get_context_pack',
  'query_code_graph',
  'list_repo_tree',
  'search_code',
  'read_file_slice',
  'load_skill',
  'sandbox_http_probe',
  'submit_variants',
] as const;

const RED_PROBE_AND_SUBMIT_TOOLS = [
  ...RED_ANALYZE_TOOLS,
  'run_in_sandbox',
] as const;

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
const editFileBlockInputSchema = z.object({ findingId: z.string(), relativePath: z.string() });
const writeNewFileInputSchema = z.object({ findingId: z.string(), relativePath: z.string() });
const submitVariantsCallSchema = z.object({
  findingId: z.string(),
  round: z.number(),
  variants: z.array(z.unknown()),
});
const submitVariantsResultSchema = z.object({ accepted: z.array(z.string()) });

function isEditBlockApplied(_input: unknown, output: unknown): boolean {
  return typeof output === 'object' && output !== null && (output as { applied?: unknown }).applied === true;
}

function isNewFileCreated(_input: unknown, output: unknown): boolean {
  return typeof output === 'object' && output !== null && (output as { created?: unknown }).created === true;
}

function isSandboxPassed(output: unknown): boolean {
  if (typeof output !== 'object' || output === null) return false;
  const r = output as { exitCode?: unknown; timedOut?: unknown };
  return r.exitCode === 0 && r.timedOut !== true;
}

function isHttpProbeOk(output: unknown): boolean {
  if (typeof output !== 'object' || output === null) return false;
  return (output as { ok?: unknown }).ok === true;
}

function isEditToolOutcome(r: { toolName: string; input: unknown; output: unknown; isError: boolean }): boolean {
  if (r.isError) return false;
  return (
    r.toolName === 'apply_worktree_patch' ||
    (r.toolName === 'edit_file_block' && isEditBlockApplied(r.input, r.output)) ||
    (r.toolName === 'write_new_file' && isNewFileCreated(r.input, r.output))
  );
}

function blueUnlockRequires(snapshot: FsmRuntimeSnapshot): string[] {
  let lastEditIdx = -1;
  for (let i = snapshot.lastToolResults.length - 1; i >= 0; i -= 1) {
    if (isEditToolOutcome(snapshot.lastToolResults[i]!)) {
      lastEditIdx = i;
      break;
    }
  }
  if (lastEditIdx === -1) return ['submit_remediation_plan'];

  const postEditResults = snapshot.lastToolResults.slice(lastEditIdx + 1);
  const verifyPassed = postEditResults.some(
    (r) =>
      !r.isError &&
      ((r.toolName === 'run_in_sandbox' && isSandboxPassed(r.output)) ||
        (r.toolName === 'sandbox_http_probe' && isHttpProbeOk(r.output))),
  );
  const verifyAttempts = postEditResults.filter(
    (r) => r.toolName === 'run_in_sandbox' || r.toolName === 'sandbox_http_probe',
  ).length;

  if (verifyPassed || verifyAttempts >= LOCAL_VERIFY_DEADLOCK_CAP) {
    return [];
  }
  return ['submit_remediation_plan'];
}

interface AgentRuntime {
  ctx: RequestContext;
  incidentId: string;
  sessionId: string;
  targetId: string;
  appRoot: string;
  baseBranch: string;
  findingId: string;
  findingKey: string;
  subject: ExploitSubject;
  codeGraph: SecurityCodeGraph;
  sourceRoots?: readonly string[];
  envFile?: string;
  envOverrides?: Readonly<Record<string, string>>;
  scenarioRuntime: ScenarioRuntime;
  blackboard: IncidentBlackboard;
  lastActivePttLeafId?: string | null;
  getRounds: () => readonly ContextPackRoundInput[];
  /** Sandbox for the agent's own tool runs, cost-recorded under the agent's role. */
  sandboxFor: (role: 'patch-engineer' | 'red-team-verifier') => SandboxExecutor;
  costRecorder?: BestEffortCostTelemetry;
  envFilePath?: string;
  redactor: SecretRedactor;
  abortSignal?: AbortSignal;
}

async function buildAgentTools(
  deps: EngagementStepDeps,
  runtime: AgentRuntime,
  workerId: string,
  role: 'patch-engineer' | 'red-team-verifier',
  contextPack?: ContextPack,
) {
  const sandbox = runtime.sandboxFor(role);
  const fleetGraphProvider = deps.fleetGraphProvider
    ? () => deps.fleetGraphProvider!(runtime.ctx.orgId)
    : deps.fleetGraphService
      ? async () => (await deps.fleetGraphService!.getFleetGraph(runtime.ctx.orgId)).fleet
      : undefined;
  return createSecurityTools({
    orgId: runtime.ctx.orgId,
    workerId,
    sessionId: runtime.sessionId,
    workspaceRoot: runtime.appRoot,
    codeGraph: runtime.codeGraph,
    capabilityGrantRepository: deps.capabilityGrantRepository,
    auditRepository: deps.auditRepository,
    clock: deps.clock,
    sandboxExecutor: sandbox,
    secretRedactor: runtime.redactor,
    sandboxEnvFilePath: runtime.envFilePath,
    findingWorktrees: new Map([[runtime.findingKey, runtime.appRoot]]),
    contextPack,
    ...(fleetGraphProvider ? { fleetGraphProvider } : {}),
    httpProber: ({ requests }) =>
      probeSandboxHttp(
        sandbox,
        runtime.appRoot,
        { requests, runtime: runtime.scenarioRuntime },
        { redactor: runtime.redactor },
      ),
  });
}

async function detectHunkModifiedFunctions(
  appRoot: string,
  baseBranch: string,
  patchedFiles: readonly string[],
): Promise<Array<{ name: string; file: string; change: 'modified' }>> {
  if (patchedFiles.length === 0) return [];
  let diffText = '';
  try {
    diffText = await git(appRoot, ['diff', '--unified=0', '--relative', `refs/heads/${baseBranch}`, 'HEAD']);
  } catch {
    return [];
  }

  const changedRanges = new Map<string, Array<{ start: number; end: number }>>();
  let currentFile: string | null = null;
  for (const line of diffText.split(/\r?\n/)) {
    if (line.startsWith('+++ b/')) {
      currentFile = line.slice('+++ b/'.length).trim();
    } else if (line.startsWith('@@ ') && currentFile) {
      const m = /\+(\d+)(?:,(\d+))?/.exec(line);
      if (m) {
        const start = Number(m[1]);
        const count = m[2] !== undefined ? Number(m[2]) : 1;
        const end = start + Math.max(1, count) - 1;
        const list = changedRanges.get(currentFile) ?? [];
        list.push({ start, end });
        changedRanges.set(currentFile, list);
      }
    }
  }

  const out: Array<{ name: string; file: string; change: 'modified' }> = [];
  for (const relFile of patchedFiles) {
    const ext = path.extname(relFile).toLowerCase();
    if (!['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'].includes(ext)) continue;
    const ranges = changedRanges.get(relFile);
    if (!ranges || ranges.length === 0) continue;
    const absPath = path.join(appRoot, relFile);
    if (!existsSync(absPath)) continue;

    const sourceText = readFileSync(absPath, 'utf-8');
    const sourceFile = ts.createSourceFile(relFile, sourceText, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      let fnName: string | null = null;
      if (ts.isFunctionDeclaration(node) && node.name) {
        fnName = node.name.text;
      } else if (ts.isMethodDeclaration(node) && ts.isIdentifier(node.name)) {
        fnName = node.name.text;
      } else if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        node.initializer &&
        (ts.isArrowFunction(node.initializer) || ts.isFunctionExpression(node.initializer))
      ) {
        fnName = node.name.text;
      }
      if (fnName) {
        const startLine = sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1;
        const endLine = sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line + 1;
        if (ranges.some((r) => r.start <= endLine && r.end >= startLine)) {
          out.push({ name: fnName, file: relFile, change: 'modified' });
        }
      }
      node.forEachChild(visit);
    };
    visit(sourceFile);
  }
  return out;
}

function mapRouteFieldToBlindHint(field: RouteInputField): BlindFieldSchemaHint {
  const lower = field.type.trim().toLowerCase();
  let type: BlindFieldSchemaHint['type'];
  if (lower.includes('[]') || lower === 'array' || lower.startsWith('array<') || lower.startsWith('list')) {
    type = 'array';
  } else if (lower === 'number' || lower === 'int' || lower === 'integer' || lower === 'float' || lower === 'decimal') {
    type = 'number';
  } else if (lower === 'boolean' || lower === 'bool') {
    type = 'boolean';
  } else if (lower === 'object' || lower === 'record' || lower.startsWith('record<') || lower === 'dict') {
    type = 'object';
  } else if (lower === 'string' || lower === 'uuid' || lower === 'email' || lower === 'url') {
    type = 'string';
  }

  let location: BlindFieldSchemaHint['location'];
  if (field.source === 'body' || field.source === 'dto') location = 'body';
  else if (field.source === 'query') location = 'query';
  else if (field.source === 'headers') location = 'header';
  else if (field.source === 'params') location = 'path';

  return {
    name: field.name,
    ...(type ? { type } : {}),
    ...(location ? { location } : {}),
  };
}

function extractRouteSchemaHintsForExploit(
  codeGraph: SecurityCodeGraph,
  originalExploit: VariantScenario,
): BlindRouteSchemaHints | undefined {
  const seen = new Set<string>();
  const fields: BlindFieldSchemaHint[] = [];

  for (const req of originalExploit.requests) {
    const barePath = req.path.split('?')[0] ?? req.path;
    const raw = querySecurityCodeGraph(codeGraph, {
      query: 'inspect_route_contract',
      filter: `${req.method} ${barePath}`,
      limit: 5,
    }) as {
      contracts?: Array<{
        inputSchemaFields?: RouteInputField[];
        acceptedHeaders?: string[];
      }>;
    };
    for (const contract of raw.contracts ?? []) {
      for (const f of contract.inputSchemaFields ?? []) {
        const mapped = mapRouteFieldToBlindHint(f);
        const key = `${mapped.location ?? 'any'}:${mapped.name}`;
        if (!seen.has(key)) {
          seen.add(key);
          fields.push(mapped);
        }
      }
      for (const header of contract.acceptedHeaders ?? []) {
        const key = `header:${header.toLowerCase()}`;
        if (!seen.has(key)) {
          seen.add(key);
          fields.push({ name: header, type: 'string', location: 'header' });
        }
      }
    }
  }

  return fields.length > 0 ? { fields } : undefined;
}

async function computeRoundSemanticAstDiff(
  runtime: AgentRuntime,
  patchedFiles: readonly string[],
): Promise<SemanticAstDiff> {
  const afterGraph = buildSecurityCodeGraph({
    workspaceRoot: runtime.appRoot,
    targetId: runtime.targetId,
    auditScope: 'full_service',
    ...(runtime.sourceRoots ? { sourceRoots: runtime.sourceRoots } : {}),
    ...(runtime.envFile ? { envFile: runtime.envFile } : {}),
    ...(runtime.envOverrides ? { envOverrides: runtime.envOverrides } : {}),
  });
  const baseDiff = extractSemanticAstDiff({
    beforeGraph: runtime.codeGraph,
    afterGraph,
    changedFiles: patchedFiles,
  });
  const hunkFns = await detectHunkModifiedFunctions(runtime.appRoot, runtime.baseBranch, patchedFiles);
  const existing = new Set(baseDiff.changedFunctions.map((f) => `${f.file}::${f.name}`));
  for (const fn of hunkFns) {
    if (!existing.has(`${fn.file}::${fn.name}`)) {
      baseDiff.changedFunctions.push(fn);
      existing.add(`${fn.file}::${fn.name}`);
    }
  }
  return baseDiff;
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
      const blueContextPack = buildContextPack({
        role: 'blue',
        subject: runtime.subject,
        graph: runtime.codeGraph,
        rounds: runtime.getRounds(),
        blueContext: context,
      });
      const tools = {
        ...(await buildAgentTools(deps, runtime, worker.id, 'patch-engineer', blueContextPack)),
        submit_remediation_plan: tool({
          description:
            'After editing the code and running local verification, submit your RemediationPlan and your own changeKind guess (stateless/stateful). Call exactly once.',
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
            ? context.trustGateFeedbackFor === 'dependency_upgrade'
              ? ' The harness first tried a deterministic dependency upgrade; it was REJECTED by independent ' +
                'verification gates (see trustGateFeedback) and has been reverted. You have not submitted a candidate ' +
                'yet: write your own fix, keep the app healthy and the diff in scope.'
              : ' Your previous candidate held against Red but was REJECTED by independent verification gates ' +
                '(see trustGateFeedback); fix the root cause more generally, keep the app healthy and the diff in scope.'
            : ''),
        encodeUntrustedData('blue_context', context),
        `Use get_context_pack, read_file_slice, or search_code to inspect context and code, then edit with edit_file_block / write_new_file / apply_worktree_patch ` +
          `for findingId "${findingKey}" (at most ${context.constraints.maxFilesChanged} files and ${context.constraints.maxLinesChanged} changed lines; never edit an existing test). ` +
          'Next verify locally using sandbox_http_probe or run_in_sandbox, and finally call submit_remediation_plan once. If you cannot patch safely, call report_unpatchable.',
      ].join('\n\n');

      let steps: readonly StepLike[];
      let inputTokens = 0;
      let outputTokens = 0;
      await runtime.costRecorder?.emitThinking(runtime.ctx, {
        incidentId: runtime.incidentId,
        phase: 'started',
        role: 'patch-engineer',
        workerId: worker.id,
        modelId: resolved.modelId,
        round,
        findingId: runtime.findingId,
        findingKey,
      });
      try {
        const loopResult = await runWorkerLoop({
          model: resolved.model,
          callSettings: resolved.callSettings,
          instructions: systemPrompt,
          prompt,
          tools,
          fsm: {
            initialPhase: 'COMPREHEND_AND_LOCALIZE',
            phases: {
              COMPREHEND_AND_LOCALIZE: {
                allowedTools: BLUE_READ_TOOLS,
                nextPhaseOnSuccess: {
                  get_context_pack: 'PATCH_AND_LINT',
                  query_code_graph: 'PATCH_AND_LINT',
                  list_repo_tree: 'PATCH_AND_LINT',
                  search_code: 'PATCH_AND_LINT',
                  read_file_slice: 'PATCH_AND_LINT',
                  load_skill: 'PATCH_AND_LINT',
                },
              },
              PATCH_AND_LINT: {
                allowedTools: BLUE_PATCH_AND_VERIFY_TOOLS,
                unlockRequires: blueUnlockRequires,
                nextPhaseOnSuccess: {
                  edit_file_block: { target: 'LOCAL_VERIFY', when: isEditBlockApplied },
                  write_new_file: { target: 'LOCAL_VERIFY', when: isNewFileCreated },
                  apply_worktree_patch: 'LOCAL_VERIFY',
                },
              },
              LOCAL_VERIFY: {
                allowedTools: BLUE_PATCH_AND_VERIFY_TOOLS,
                unlockRequires: blueUnlockRequires,
                nextPhaseOnSuccess: {
                  sandbox_http_probe: { target: 'SUBMIT_PLAN', when: (_in, out) => isHttpProbeOk(out) },
                  run_in_sandbox: { target: 'SUBMIT_PLAN', when: (_in, out) => isSandboxPassed(out) },
                },
              },
              SUBMIT_PLAN: {
                allowedTools: BLUE_PATCH_AND_VERIFY_TOOLS,
                unlockRequires: blueUnlockRequires,
              },
            },
            terminalTools: ['submit_remediation_plan', 'report_unpatchable'],
            submitRunwaySteps: 2,
          },
          maxSteps: MAX_STEPS,
          progressBudget: { baseSteps: 12, maxExtendedSteps: 20, extendPerNovelStep: 2 },
          enableScratchpad: true,
          timeoutMs,
          ...(runtime.abortSignal ? { abortSignal: runtime.abortSignal } : {}),
          redactor: runtime.redactor,
          keepLastObservations: 5,
          includeAuthorizedSecurityFraming: true,
          onStepUsage: ({ inputTokens: stepIn, outputTokens: stepOut }) => {
            inputTokens += stepIn;
            outputTokens += stepOut;
          },
          extractOutput: ({ steps: rawSteps }) => rawSteps as readonly StepLike[],
        });

        await runtime.costRecorder?.recordLlmUsage(runtime.ctx, {
          incidentId: runtime.incidentId,
          role: 'patch-engineer',
          modelId: resolved.modelId,
          inputTokens,
          outputTokens,
        });
        steps = loopResult.output;
      } catch (error) {
        if (isBudgetError(error)) return { kind: 'no_patch', reason: 'Blue ran out of time' };
        throw error;
      } finally {
        await runtime.costRecorder?.emitThinking(runtime.ctx, {
          incidentId: runtime.incidentId,
          phase: 'finished',
          role: 'patch-engineer',
          workerId: worker.id,
          modelId: resolved.modelId,
          round,
          findingId: runtime.findingId,
          findingKey,
          inputTokens,
          outputTokens,
        });
      }

      const unpatchable = successfulCalls(steps, 'report_unpatchable')
        .map((call) => unpatchableSchema.safeParse(call.output))
        .find((parsed) => parsed.success);
      // Free text from the model: redact before it reaches events, audit or incident state.
      if (unpatchable?.success) return { kind: 'unpatchable', reason: runtime.redactor.redact(unpatchable.data.reason) };

      const appliedPatch = successfulCalls(steps, 'apply_worktree_patch').some((call) => {
        const parsed = applyPatchInputSchema.safeParse(call.input);
        return parsed.success && parsed.data.findingId === findingKey;
      });
      const appliedBlock = successfulCalls(steps, 'edit_file_block').some((call) => {
        const parsed = editFileBlockInputSchema.safeParse(call.input);
        return parsed.success && parsed.data.findingId === findingKey && isEditBlockApplied(call.input, call.output);
      });
      const createdFile = successfulCalls(steps, 'write_new_file').some((call) => {
        const parsed = writeNewFileInputSchema.safeParse(call.input);
        return parsed.success && parsed.data.findingId === findingKey && isNewFileCreated(call.input, call.output);
      });
      const applied = appliedPatch || appliedBlock || createdFile;

      const submissions = successfulCalls(steps, 'submit_remediation_plan')
        .map((call) => blueSubmissionSchema.safeParse(call.output))
        .flatMap((parsed) => (parsed.success ? [parsed.data] : []));
      const submission = submissions[submissions.length - 1];
      if (!applied) return { kind: 'no_patch', reason: 'No successful worktree edit call this round' };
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
      const semanticAstDiff = await computeRoundSemanticAstDiff(runtime, context.patchedFilesList);
      runtime.blackboard.changedFiles = [...context.patchedFilesList];
      runtime.blackboard.semanticAstDiff = semanticAstDiff;
      const redProjection = projectForRed(runtime.blackboard);
      const nextTask = redProjection.redPtt ? selectNextBreadthTask(redProjection.redPtt) : null;

      const redContextPack = buildContextPack({
        role: 'red',
        subject: runtime.subject,
        graph: runtime.codeGraph,
        rounds: runtime.getRounds(),
        redContext: context,
      });
      const tools = await buildAgentTools(deps, runtime, worker.id, 'red-team-verifier', redContextPack);
      const prompt = [
        UNTRUSTED_DATA_INSTRUCTION,
        `Engagement round ${round} for finding "${findingKey}". Blue has patched the files listed in patchedFilesList. ` +
          'The public variants below are replayed automatically, as are deterministic mutations of earlier exploits; ' +
          'propose NEW delivery variants that might bypass the patch.',
        ...(redProjection.redPtt
          ? [`Pentesting Task Tree:\n${renderPttPromptView(redProjection.redPtt)}`]
          : []),
        ...(nextTask
          ? [`Priority attack lane: ${nextTask.label}${nextTask.endpoint ? ` [${nextTask.endpoint}]` : ''}`]
          : []),
        encodeUntrustedData('semantic_ast_diff', redProjection.semanticAstDiff),
        encodeUntrustedData('red_context', context),
        `Inspect context with get_context_pack, read the patched code with read_file_slice, optionally probe with sandbox_http_probe, then call submit_variants ONCE with findingId "${findingKey}", ` +
          `round ${round}, up to 8 variants and NO impactCheck (it is frozen).`,
      ].join('\n\n');

      let steps: readonly StepLike[];
      let inputTokens = 0;
      let outputTokens = 0;
      await runtime.costRecorder?.emitThinking(runtime.ctx, {
        incidentId: runtime.incidentId,
        phase: 'started',
        role: 'red-team-verifier',
        workerId: worker.id,
        modelId: resolved.modelId,
        round,
        findingId: runtime.findingId,
        findingKey,
      });
      try {
        const loopResult = await runWorkerLoop({
          model: resolved.model,
          callSettings: resolved.callSettings,
          instructions: systemPrompt,
          prompt,
          tools,
          fsm: {
            initialPhase: 'ANALYZE_DIFF',
            phases: {
              ANALYZE_DIFF: {
                allowedTools: RED_ANALYZE_TOOLS,
                nextPhaseOnSuccess: {
                  get_context_pack: 'PROBE_AND_SUBMIT',
                  query_code_graph: 'PROBE_AND_SUBMIT',
                  list_repo_tree: 'PROBE_AND_SUBMIT',
                  search_code: 'PROBE_AND_SUBMIT',
                  read_file_slice: 'PROBE_AND_SUBMIT',
                  load_skill: 'PROBE_AND_SUBMIT',
                },
              },
              PROBE_AND_SUBMIT: {
                allowedTools: RED_PROBE_AND_SUBMIT_TOOLS,
              },
            },
            terminalTools: ['submit_variants'],
            submitRunwaySteps: 2,
          },
          maxSteps: MAX_STEPS,
          progressBudget: { baseSteps: 12, maxExtendedSteps: 20, extendPerNovelStep: 2 },
          enableScratchpad: true,
          timeoutMs,
          ...(runtime.abortSignal ? { abortSignal: runtime.abortSignal } : {}),
          redactor: runtime.redactor,
          keepLastObservations: 5,
          includeAuthorizedSecurityFraming: true,
          onStepUsage: ({ inputTokens: stepIn, outputTokens: stepOut }) => {
            inputTokens += stepIn;
            outputTokens += stepOut;
          },
          extractOutput: ({ steps: rawSteps }) => rawSteps as readonly StepLike[],
        });

        await runtime.costRecorder?.recordLlmUsage(runtime.ctx, {
          incidentId: runtime.incidentId,
          role: 'red-team-verifier',
          modelId: resolved.modelId,
          inputTokens,
          outputTokens,
        });
        steps = loopResult.output;
      } catch (error) {
        // Red's LLM tier is optional: the deterministic tier still runs.
        if (isBudgetError(error)) return [];
        const errClass = classifyPipelineError(error);
        if (errClass === 'infra_retryable' || errClass === 'silent_refusal') return [];
        throw error;
      } finally {
        await runtime.costRecorder?.emitThinking(runtime.ctx, {
          incidentId: runtime.incidentId,
          phase: 'finished',
          role: 'red-team-verifier',
          workerId: worker.id,
          modelId: resolved.modelId,
          round,
          findingId: runtime.findingId,
          findingKey,
          inputTokens,
          outputTokens,
        });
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
      if (runtime.blackboard.redPtt && nextTask) {
        const node = runtime.blackboard.redPtt.nodes[nextTask.nodeId];
        if (node && node.id !== runtime.blackboard.redPtt.rootId && node.children.length === 0 && node.status !== 'confirmed') {
          runtime.lastActivePttLeafId = nextTask.nodeId;
          runtime.blackboard.redPtt = applyLeafOnlyUpdate(runtime.blackboard.redPtt, {
            op: 'update_leaf',
            nodeId: nextTask.nodeId,
            status: variants.length === 0 ? 'failed' : 'in_progress',
            evidence:
              variants.length === 0
                ? `Round ${round}: no bypass variants proposed`
                : `Round ${round}: proposed ${variants.length} variant(s)`,
          });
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
      recordWinningExploit: base.recordWinningExploit,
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
      const { winningExploits } = detail.incident.detail;
      const pending = findingsToEngage(detail.findings);
      if (pending.length === 0) return { kind: 'continue' };
      const subject = resolveExploitSubject(detail.incident);
      // Lockfile sync, the deterministic upgrade and the ChangeClassifier's package all need an npm
      // advisory; a hypothesis finding (no package) skips them.
      const advisory = subject.kind === 'advisory' ? subject : null;
      const npmPackage = subjectNpmPackage(subject);

      const target = await deps.targets.getByTargetId(ctx.orgId, incident.targetId);
      if (!target) throw new NotFoundError(`Target '${incident.targetId}' is not registered`);
      const { manifest } = target;
      const targetRoot = resolveContainedPath(deps.fixturesRoot, incident.targetId, { mustExist: true, allowRoot: false });
      const subPath = path.relative(gitToplevel(targetRoot), realpathSync(targetRoot));
      const redactor = createSecretRedactor(deps.collectOrgSecrets ? await deps.collectOrgSecrets(ctx.orgId) : []);
      const telemetry = bestEffortCostTelemetry(deps.costRecorder);
      const targetSandbox = bindSandboxToTargetBuilder(
        deps.sandbox,
        deps.targetImageBuilder,
        manifest,
        targetRoot,
      );
      const encryptedEnv = deps.vaultCrypto
        ? await deps.targets.getEncryptedEnv(ctx.orgId, incident.targetId)
        : null;
      const vaultedEnv = deps.vaultCrypto ? decryptTargetDotEnv(deps.vaultCrypto, encryptedEnv) : null;
      // Sandbox cost per role (I5): each agent / gate gets its own recorded executor.
      const sandboxFor = (role: string): SandboxExecutor =>
        wrapSandboxWithCostRecorder(targetSandbox, telemetry, ctx, incident.id, role);
      const arbiterSandbox = sandboxFor('arbiter');
      const trustGateSandbox = sandboxFor('trust-gate');
      const lockfileRelPath =
        manifest.dependencyManifests.find((m) => m.ecosystem === 'npm')?.lockfilePath ?? 'package-lock.json';
      const baseModulesDir = path.join(targetRoot, 'node_modules');

      return withMaterializedTargetEnvFile(
        {
          orgId: ctx.orgId,
          targetId: incident.targetId,
          targetRoot,
          fallbackEnvFile: manifest.runtime.envFile,
          worktreesRoot: deps.worktreesRoot,
          targetsRepo: deps.targets,
          vaultCrypto: deps.vaultCrypto,
        },
        async (envFilePath) => {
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
      };

      const poolAbort = new AbortController();
      const processOneFinding = async (finding: (typeof pending)[number]): Promise<string | null> => {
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

        await serializedIncidents.transitionFinding(ctx, incident.id, finding.id, 'engaging', {
          reason: 'Red/Blue engagement started',
        });
        await serializedIncidents.emitEvent(ctx, incident.id, 'NODE_STARTED', { step: 'engagement', findingId: finding.id });

        const codeGraph = buildSecurityCodeGraph({
          workspaceRoot: appRoot,
          targetId: incident.targetId,
          auditScope: 'full_service',
          ...(manifest.sourceRoots ? { sourceRoots: manifest.sourceRoots } : {}),
          envFile: manifest.runtime.envFile,
          ...(vaultedEnv ? { envOverrides: vaultedEnv.envMap } : {}),
        });
        const schemaHints = extractRouteSchemaHintsForExploit(codeGraph, original.exploit);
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
          redPtt: createSurfaceAttackTree({ subject, codeGraph }),
        };
        const agentRuntime: AgentRuntime = {
          ctx,
          incidentId: incident.id,
          sessionId: incident.sessionId,
          targetId: incident.targetId,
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
          lastActivePttLeafId: null,
          getRounds: trackedRecorder.getRounds,
          sandboxFor,
          costRecorder: telemetry,
          envFilePath,
          redactor,
          abortSignal: poolAbort.signal,
        };
        const evaluate: ScenarioEvaluator = async (scenario) => {
          try {
            syncAdvisoryPackage();
            const result = await evaluateWithFrozenOracle({
              oracle,
              spec: JSON.parse(oracle.script) as unknown,
              requests: scenario.requests,
              runtime,
              sandbox: arbiterSandbox,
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
            try {
              syncAdvisoryPackage();
            } catch (error) {
              // Fail closed: never grade a candidate whose installed dependency differs from its lockfile.
              if (error instanceof ValidationError) {
                verifiedRun = null;
                return { verdict: 'rejected', failedGateIds: [...trustGateIdSchema.options] };
              }
              throw error;
            }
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
              sandbox: trustGateSandbox,
              appRoot,
              envFilePath,
              redactor,
              repo: gateRepo,
              clock: deps.clock,
              redScenarios,
              evaluateKnown,
              ...(schemaHints ? { schemaHints } : {}),
              classification: {
                advisoryPackage: npmPackage,
                declaredChangeKind: declaredChangeKind ?? null,
                policy,
              },
            });
            // Gatekeeper reviews only verified patches, before the report is persisted. Its verdict
            // can move level 2 to level 3, never the reverse, and never touches the gate verdict.
            let report = gateRun.report;
            if (gateRun.verdict === 'verified' && deps.gatekeeper) {
              const diff = await git(appRoot, ['diff', '--relative', `refs/heads/${manifest.baseBranch}...${commitSha}`]).catch(() => '');
              const review = await deps.gatekeeper.review(ctx, {
                incidentId: incident.id,
                findingId: finding.id,
                findingTitle: finding.title,
                vulnClass: finding.vulnClass,
                targetId: incident.targetId,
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
            // Stores the report (incl. change class + autonomy level) and emits TRUST_GATE_RESULT and
            // CHANGE_CLASSIFIED. P2 keeps the level-3 path (publisher) whatever the level says.
            await serializedIncidents.recordTrustReport(ctx, report);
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
          subject,
          oracle,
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
            blue: createBlueAgent(deps, agentRuntime, incident.accountableHumanId),
            red: createRedAgent(deps, agentRuntime, incident.accountableHumanId),
            evaluate,
            workspace,
            recorder: trackedRecorder.recorder,
            trustGate,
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

        const verified = verifiedRun as { diffSha256: string; heldOutTried: number } | null;
        if (outcome.outcome === 'candidate_ready' && verified && verified.diffSha256 === outcome.diffSha256) {
          // Only a `verified` Trust Report moves the finding on; the publisher re-checks it per diff.
          await serializedIncidents.transitionFinding(ctx, incident.id, finding.id, 'verified', {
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
          return null;
        }
        const reason = redactor
          .redact(outcome.outcome === 'escalated' ? outcome.reason : 'Candidate has no verified Trust Report for its diff')
          .slice(0, 1000);
        await abandonOpenRounds(trackedRecorder);
        await serializedIncidents.transitionFinding(ctx, incident.id, finding.id, 'escalated', { reason });
        return `${finding.findingKey}: ${reason}`;
      };

      const poolSize = Math.min(MAX_PARALLEL_FINDINGS, pending.length);
      const outcomesByIndex = new Array<string | null>(pending.length).fill(null);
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

      const escalations = outcomesByIndex.filter((item): item is string => item !== null);
      if (escalations.length > 0) {
        return { kind: 'terminal', status: 'escalated', reason: escalations.join('; ').slice(0, 1000) };
      }
      return { kind: 'continue' };
        },
      );
    },
  };
}
