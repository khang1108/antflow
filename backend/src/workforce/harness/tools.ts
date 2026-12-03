import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tool } from 'ai';
import * as ts from 'typescript';
import { z } from 'zod';
import { ForbiddenError, NotFoundError, ValidationError } from '../../core/errors';
import type { Clock } from '../../core/security/ports';
import type { AuditRepository } from '../../core/auditRepository';
import type { RequestContext } from '../../core/context';
import { GIT_SAFE_ARGS } from '../../platform/targets/targetRegistry';
import { agentPrincipalId, enforceAgentScope, type AgentActor } from './agentPermissions';
import { isBlockedSensitivePath, resolveContainedPath } from '../../engine/guardrails/pathContainment';
import { buildSafeChildEnv, type SecretRedactor } from '../../engine/guardrails/secretRedactor';
import type { SandboxExecutor } from '../../engine/sandbox/dockerSandbox';
import { loadSkillPacks } from './definitions/skills';
import {
  extractAstCompoundContext,
  queryFleetKnowledgeGraph,
  querySecurityCodeGraph,
  type FleetKnowledgeGraph,
  type SecurityCodeGraph,
} from '../../engine/code-graph';
import { approvalGateArtifactSchema, type ApprovalGateArtifact } from '../../contracts/types';
import { environmentPlanSchema, type EnvironmentPlan } from '../../contracts/environmentPlan';
import {
  impactCheckSpecSchema,
  MAX_ENGAGEMENT_ROUNDS_PER_FINDING,
  MAX_SCENARIO_REQUESTS,
  type VariantRequest,
  variantRequestSchema,
  variantScenarioSchema,
} from '../../contracts/incident';
import {
  hashImpactCheck,
  reviewImpactCheck,
  reviewVariantScenario,
} from '../roles/arbiter/arbiter';

export interface SandboxHttpProbeResponse {
  index: number;
  copy?: number;
  status: number | null;
  headers?: Record<string, string>;
  durationMs?: number;
  bodyPreview: string;
  error?: string;
}

export interface SandboxHttpProbeResult {
  ok: boolean;
  responses: SandboxHttpProbeResponse[];
  healthAliveAfter: boolean;
  error?: string;
  /** Principal-recipe setup steps of this probe: status and variable names set, never values. */
  setup?: Array<{ status: number | null; extracted: string[] }>;
  /** Design §14.6: what other system members logged during this probe (redacted). */
  observations?: Array<{ service: string; lines: string[] }>;
}

export type SandboxHttpProber = (input: {
  findingId?: string;
  /** Design §14.6: the system member (targetId) to probe; required when the system has several. */
  service?: string;
  requests: VariantRequest[];
}) => Promise<SandboxHttpProbeResult> | SandboxHttpProbeResult;

export interface TrafficReaderInput {
  incidentId?: string;
  route?: string;
  ruleId?: string;
  timeRange: { from: string; to: string };
  limit?: number;
}

export type TrafficReader = (
  input: TrafficReaderInput,
) => Promise<Record<string, unknown>> | Record<string, unknown>;

export interface ContainmentProposalInput {
  incidentId: string;
  playbookEntryId: string;
  routeScope: string[];
  ttlMinutes: number;
}

export type ContainmentProposer = (
  input: ContainmentProposalInput,
) => Promise<Record<string, unknown>> | Record<string, unknown>;

export interface TryEnvironmentResult {
  stage: 'validate' | 'build' | 'boot' | 'health';
  ok: boolean;
  log: string;
  note?: string;
}

export type EnvironmentPlanTester = (
  plan: EnvironmentPlan,
) => Promise<TryEnvironmentResult> | TryEnvironmentResult;

export interface SecurityToolsContext {
  orgId: string;
  /** The agent whose run receives these tools; every scoped call is checked and audited under it. */
  agent: AgentActor;
  /** Correlation id of the run (incident, campaign or audit session). */
  sessionId: string;
  /** Real, already-git-managed repo or finding worktree root the read-only tools operate on. */
  workspaceRoot: string;
  codeGraph: SecurityCodeGraph;
  auditRepository: AuditRepository;
  clock: Clock;
  sandboxExecutor: SandboxExecutor;
  /** Scrubs secret literals/patterns out of anything handed back to the LLM or logged. */
  secretRedactor: SecretRedactor;
  /** Target's own `.env.sandbox` (e.g. a fixture's JWT_TEST_SECRET), passed to run_in_sandbox. */
  sandboxEnvFilePath?: string;
  /** findingId -> isolated worktree absolute path, pre-created by the orchestrator (future F12). */
  findingWorktrees: ReadonlyMap<string, string>;
  /** Only ever defined once real ApprovalRequest persistence (future F13) is wired in. */
  onSubmitApprovalGate?: (artifact: ApprovalGateArtifact) => Promise<void>;
  /** Role-scoped ContextPack injected by the engagement step (T8); read-only via get_context_pack. */
  contextPack?: unknown;
  /** Optional org-scoped multi-repo FleetKnowledgeGraph provider for cross-service exploration. */
  fleetGraphProvider?: () => Promise<FleetKnowledgeGraph> | FleetKnowledgeGraph;
  httpProber?: SandboxHttpProber;
  environmentTester?: EnvironmentPlanTester;
  trafficReader?: TrafficReader;
  containmentProposer?: ContainmentProposer;
  execFileSyncFn?: typeof execFileSync;
  /** Org-approved skill version body (design §10.2); null serves the shipped SKILL.md. */
  resolveSkillOverride?: (skillId: string) => Promise<string | null>;
}

function toRequestContext(context: SecurityToolsContext): RequestContext {
  return { orgId: context.orgId, actorId: agentPrincipalId(context.agent.name), correlationId: context.sessionId };
}

interface GateParams {
  actionScope: string;
  targetType: string;
  targetId: string;
}

function gateParams(_context: SecurityToolsContext, actionScope: string, targetId: string): GateParams {
  const [domain] = actionScope.split(':');
  return { actionScope, targetType: domain ?? 'unknown', targetId };
}

/**
 * Checks the scope against the agent's team ceiling and the human-gated scopes, audits the
 * decision, then runs the tool body. Path containment is enforced inside the body; a
 * ForbiddenError raised there is logged as a denial too — passing the scope check never implies
 * the operation was safe.
 */
async function runGated<T>(context: SecurityToolsContext, params: GateParams, fn: () => Promise<T> | T): Promise<T> {
  await enforceAgentScope(
    { orgId: context.orgId, correlationId: context.sessionId, auditRepository: context.auditRepository },
    context.agent,
    params,
  );
  try {
    return await fn();
  } catch (error) {
    if (error instanceof ForbiddenError) {
      await context.auditRepository.append(toRequestContext(context), {
        action: params.actionScope,
        targetType: params.targetType,
        targetId: params.targetId,
        outcome: 'denied',
        evidence: { reason: 'blocked_after_scope_check', message: error.message },
      });
    }
    throw error;
  }
}

const MAX_TREE_ENTRIES = 2000;
const SKIPPED_DIR_NAMES = new Set(['node_modules', '.git', '.antflow-worktrees', 'worktrees']);

function safeReaddir(dirReal: string) {
  try {
    return readdirSync(dirReal, { withFileTypes: true, encoding: 'utf-8' });
  } catch {
    return [];
  }
}

function walkRepoTree(dirReal: string, relPrefix: string, out: string[]): void {
  if (out.length >= MAX_TREE_ENTRIES) return;
  for (const entry of safeReaddir(dirReal)) {
    if (out.length >= MAX_TREE_ENTRIES) return;
    if (SKIPPED_DIR_NAMES.has(entry.name)) continue;
    const relPath = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (isBlockedSensitivePath(relPath)) continue;
    out.push(entry.isDirectory() ? `${relPath}/` : relPath);
    if (entry.isDirectory()) {
      walkRepoTree(path.join(dirReal, entry.name), relPath, out);
    }
  }
}

const MAX_SEARCH_MATCHES = 50;
const MAX_HTTP_PROBES_PER_CONTEXT = 6;
const FUZZY_MATCH_THRESHOLD = 0.92;
const FUZZY_AMBIGUITY_MARGIN = 0.02;
const TS_JS_SYNTAX_EXTENSIONS = new Set(['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs']);

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  let prev = new Array<number>(n + 1);
  let curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) {
    prev[j] = j;
  }

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    const chA = a.charCodeAt(i - 1);
    for (let j = 1; j <= n; j += 1) {
      const cost = chA === b.charCodeAt(j - 1) ? 0 : 1;
      const del = (prev[j] ?? 0) + 1;
      const ins = (curr[j - 1] ?? 0) + 1;
      const sub = (prev[j - 1] ?? 0) + cost;
      curr[j] = Math.min(del, ins, sub);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[n] ?? m;
}

function normalizeWhitespaceLine(line: string): string {
  return line.trim().replace(/\s+/g, ' ');
}

interface BlockReplacementResult {
  updatedContent: string;
  startLine: number;
  endLine: number;
  matchedMode: 'exact' | 'fuzzy';
  originalSnippet: string;
  previewWithEdit: string;
}

function sliceLinesRange(text: string, startLine: number, endLine: number): string {
  const lines = text.split(/\r?\n/);
  const from = Math.max(0, startLine - 1);
  const to = Math.min(lines.length, endLine);
  return lines.slice(from, to).join('\n');
}

function applyBlockReplacement(
  originalText: string,
  relativePath: string,
  target: string,
  replacement: string,
): BlockReplacementResult {
  const usesCrlf = /\r\n/.test(originalText) && !/(?<!\r)\n/.test(originalText);
  const normText = originalText.replace(/\r\n/g, '\n');
  const normTarget = target.replace(/\r\n/g, '\n');
  const normReplacement = replacement.replace(/\r\n/g, '\n');

  const exactIndices: number[] = [];
  let cursor = 0;
  while (cursor <= normText.length) {
    const idx = normText.indexOf(normTarget, cursor);
    if (idx < 0) break;
    exactIndices.push(idx);
    cursor = idx + Math.max(1, normTarget.length);
  }

  let updatedNorm: string;
  let startLine: number;
  let endLine: number;
  let matchedMode: 'exact' | 'fuzzy';
  let targetLineCount: number;

  if (exactIndices.length > 1) {
    throw new ValidationError(
      `Target block in '${relativePath}' is ambiguous (${exactIndices.length} exact matches found); add surrounding context lines to make it unique.`,
    );
  }

  if (exactIndices.length === 1) {
    const idx = exactIndices[0]!;
    const before = normText.slice(0, idx);
    startLine = before.split('\n').length;
    targetLineCount = normTarget.split('\n').length;
    endLine = startLine + normReplacement.split('\n').length - 1;
    updatedNorm = before + normReplacement + normText.slice(idx + normTarget.length);
    matchedMode = 'exact';
  } else {
    const fileLines = normText.split('\n');
    const targetLines = normTarget.split('\n');
    targetLineCount = targetLines.length;
    if (targetLines.length > fileLines.length) {
      throw new ValidationError(
        `Target block not found in '${relativePath}'; re-read the file with read_file_slice and retry.`,
      );
    }

    const normTargetBlock = targetLines.map(normalizeWhitespaceLine).join('\n');
    const candidates: Array<{ lineIdx: number; similarity: number }> = [];

    for (let i = 0; i <= fileLines.length - targetLines.length; i += 1) {
      const windowBlock = fileLines
        .slice(i, i + targetLines.length)
        .map(normalizeWhitespaceLine)
        .join('\n');
      let similarity: number;
      if (windowBlock === normTargetBlock) {
        similarity = 1;
      } else {
        const maxLen = Math.max(windowBlock.length, normTargetBlock.length, 1);
        if (Math.abs(windowBlock.length - normTargetBlock.length) / maxLen > 0.08) {
          similarity = 0;
        } else {
          similarity = 1 - levenshteinDistance(windowBlock, normTargetBlock) / maxLen;
        }
      }
      if (similarity >= FUZZY_MATCH_THRESHOLD) {
        candidates.push({ lineIdx: i, similarity });
      }
    }

    if (candidates.length === 0) {
      throw new ValidationError(
        `Target block not found in '${relativePath}' (no exact or fuzzy >= ${FUZZY_MATCH_THRESHOLD} match). Re-read with read_file_slice.`,
      );
    }

    candidates.sort((a, b) => b.similarity - a.similarity);
    const best = candidates[0]!;
    const runnerUp = candidates[1];
    if (
      runnerUp &&
      ((best.similarity === 1 && runnerUp.similarity === 1) ||
        best.similarity - runnerUp.similarity < FUZZY_AMBIGUITY_MARGIN)
    ) {
      throw new ValidationError(
        `Target block in '${relativePath}' is ambiguous (${candidates.length} fuzzy matches); provide more unique context.`,
      );
    }

    const replacementLines = normReplacement.split('\n');
    const nextLines = [
      ...fileLines.slice(0, best.lineIdx),
      ...replacementLines,
      ...fileLines.slice(best.lineIdx + targetLines.length),
    ];
    updatedNorm = nextLines.join('\n');
    startLine = best.lineIdx + 1;
    endLine = best.lineIdx + replacementLines.length;
    matchedMode = 'fuzzy';
  }

  const updatedContent = usesCrlf ? updatedNorm.replace(/\n/g, '\r\n') : updatedNorm;
  const originalSnippet = sliceLinesRange(normText, startLine - 2, startLine + targetLineCount + 1);
  const previewWithEdit = sliceLinesRange(updatedNorm, startLine - 2, endLine + 2);

  return {
    updatedContent,
    startLine,
    endLine,
    matchedMode,
    originalSnippet,
    previewWithEdit,
  };
}

function checkFileSyntax(
  resolvedPath: string,
  relativePath: string,
  content: string,
  worktreePath: string,
): string[] {
  const ext = path.extname(relativePath).toLowerCase();
  if (TS_JS_SYNTAX_EXTENSIONS.has(ext)) {
    const transpiled = ts.transpileModule(content, {
      fileName: relativePath,
      reportDiagnostics: true,
      compilerOptions: {
        allowJs: true,
        jsx: ts.JsxEmit.ReactJSX,
        target: ts.ScriptTarget.ES2023,
        module: ts.ModuleKind.ESNext,
      },
    });
    const diagnostics = transpiled.diagnostics ?? [];
    return diagnostics
      .filter((d) => d.category === ts.DiagnosticCategory.Error)
      .map((d) => ts.flattenDiagnosticMessageText(d.messageText, '\n'));
  }

  if (ext === '.json') {
    try {
      JSON.parse(content);
      return [];
    } catch (error) {
      return [error instanceof Error ? error.message : String(error)];
    }
  }

  if (ext === '.py') {
    try {
      execFileSync('python3', ['-B', '-m', 'py_compile', resolvedPath], {
        cwd: worktreePath,
        env: buildSafeChildEnv(process.env, { PYTHONDONTWRITEBYTECODE: '1' }),
        encoding: 'utf-8',
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 5_000,
      });
      return [];
    } catch (error) {
      const stderr =
        error && typeof error === 'object' && 'stderr' in error && error.stderr
          ? String(error.stderr).trim()
          : '';
      return [stderr || (error instanceof Error ? error.message : String(error))];
    }
  }

  return [];
}

function findCalleeHints(
  codeGraph: SecurityCodeGraph,
  relativePath: string,
  startLine: number,
  endLine: number,
  blockText: string,
  functionSignature: string | null,
): Array<{ id: string; label: string; kind: string; sourceFile: string; line: number }> {
  const nodeMap = new Map(codeGraph.nodes.map((n) => [n.id, n]));
  const hints = new Map<string, { id: string; label: string; kind: string; sourceFile: string; line: number }>();

  const enclosingNodes = codeGraph.nodes.filter(
    (n) =>
      n.sourceFile === relativePath &&
      (n.kind === 'function' || n.kind === 'class') &&
      n.line >= startLine &&
      n.line <= endLine,
  );
  const enclosingIds = new Set(enclosingNodes.map((n) => n.id));

  for (const edge of codeGraph.edges) {
    if (edge.relation === 'calls' && enclosingIds.has(edge.source)) {
      const target = nodeMap.get(edge.target);
      if (target && !enclosingIds.has(target.id) && !hints.has(target.id)) {
        hints.set(target.id, {
          id: target.id,
          label: target.label,
          kind: target.kind,
          sourceFile: target.sourceFile,
          line: target.line,
        });
      }
    }
  }

  const enclosingFnName = functionSignature
    ? /(?:function|def)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/.exec(functionSignature)?.[1]
    : undefined;
  const calledNames = new Set<string>();
  const callRegex = /\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  let match: RegExpExecArray | null;
  while ((match = callRegex.exec(blockText)) !== null) {
    const name = match[1];
    if (name && name !== enclosingFnName) {
      calledNames.add(name);
    }
  }

  const symbolNodes = codeGraph.nodes.filter(
    (n) => (n.kind === 'function' || n.kind === 'class') && !enclosingIds.has(n.id),
  );
  // Prefer same-file symbols first
  const sortedSymbols = [
    ...symbolNodes.filter((n) => n.sourceFile === relativePath),
    ...symbolNodes.filter((n) => n.sourceFile !== relativePath),
  ];

  for (const node of sortedSymbols) {
    if (hints.size >= 5) break;
    const bare = node.label.replace(/^\./, '').replace(/\(\)$/, '');
    if (calledNames.has(bare) && !hints.has(node.id)) {
      hints.set(node.id, {
        id: node.id,
        label: node.label,
        kind: node.kind,
        sourceFile: node.sourceFile,
        line: node.line,
      });
    }
  }

  return Array.from(hints.values()).slice(0, 5);
}

function runRipgrepJson(
  context: SecurityToolsContext,
  query: string,
  globs: string[] | undefined,
  limit: number,
): Array<Record<string, unknown>> {
  const execFn = context.execFileSyncFn ?? execFileSync;
  const args = ['--json', '--max-count', String(limit)];
  for (const glob of globs ?? []) {
    args.push('--glob', glob);
  }
  args.push('--', query, '.');

  let stdout: string;
  try {
    stdout = execFn('rg', args, {
      cwd: context.workspaceRoot,
      env: buildSafeChildEnv(),
      encoding: 'utf-8',
      timeout: 10_000,
      maxBuffer: 10 * 1024 * 1024,
    }) as string;
  } catch (error) {
    const status = (error as { status?: number }).status;
    if (status === 1) {
      return [];
    }
    throw new ValidationError(`search_code failed: ${error instanceof Error ? error.message : String(error)}`);
  }

  return stdout
    .split(/\r?\n/)
    .filter((line) => line.length > 0)
    .map((line) => JSON.parse(line) as Record<string, unknown>)
    .filter((entry) => entry.type === 'match')
    .filter((entry) => {
      const data = entry.data as { path?: { text?: string } } | undefined;
      const matchPath = data?.path?.text;
      return !matchPath || !isBlockedSensitivePath(matchPath);
    });
}

const MAX_FILE_SLICE_CHARS = 200_000;

/**
 * Turns git's stderr into a message Blue can act on. Server paths (worktree, temp patch file) are
 * replaced so the model never sees host layout; unknown errors keep git's wording, truncated.
 */
export function describeGitApplyError(error: unknown, worktreePath: string, patchFile: string): string {
  const stderr =
    error && typeof error === 'object' && 'stderr' in error && error.stderr ? String(error.stderr) : '';
  const raw = (stderr || (error instanceof Error ? error.message : String(error)))
    .split(patchFile).join('<your diff>')
    .split(worktreePath).join('.');
  const corrupt = /corrupt patch at <your diff>:(\d+)/.exec(raw);
  if (corrupt) {
    return (
      `Malformed unified diff at line ${corrupt[1]} of your diff: every line inside a hunk must start with ' ' ` +
      `(context), '+' or '-'. Copy context lines exactly as read_file_slice returned them and never elide code with '...'.`
    );
  }
  const mismatch = /patch failed: ([^\s:]+):(\d+)/.exec(raw);
  if (mismatch) {
    return (
      `The context lines do not match the current content of ${mismatch[1]} near line ${mismatch[2]}. ` +
      `Re-read the file with read_file_slice and regenerate the hunk from its exact lines.`
    );
  }
  if (/No valid patches in input/.test(raw)) {
    return (
      `No hunks found. Start each file with '--- a/<path>' and '+++ b/<path>', followed by '@@ -l,n +l,n @@' hunks; ` +
      `send only the diff, without prose or code fences.`
    );
  }
  return `git apply failed: ${raw.trim().slice(0, 500)}`;
}

// Authoritative path extraction: `git apply --numstat` uses git's own diff parser
// (handles renames, missing a/b prefixes, etc.) instead of a hand-rolled regex over
// `---`/`+++` lines, which a crafted diff could format to dodge.
function parseExtendedDiffHeaderPaths(patchFile: string): string[] {
  const paths: string[] = [];
  const raw = readFileSync(patchFile, 'utf-8');
  for (const line of raw.split(/\r?\n/)) {
    const match = /^(?:rename from|rename to|copy from|copy to)\s+(.+)$/.exec(line);
    if (match?.[1]) {
      paths.push(match[1].trim().replace(/^"(.*)"$/, '$1'));
    }
  }
  return paths;
}

function listPatchFilePaths(worktreePath: string, patchFile: string): string[] {
  let output: string;
  try {
    output = execFileSync('git', [...GIT_SAFE_ARGS, ...GIT_APPLY_TOLERANT_ARGS, '--numstat', '-z', patchFile], {
      cwd: worktreePath,
      env: buildSafeChildEnv(),
      encoding: 'utf-8',
      timeout: 10_000,
    }) as string;
  } catch (error) {
    throw new ValidationError(describeGitApplyError(error, worktreePath, patchFile));
  }
  const paths = new Set<string>(parseExtendedDiffHeaderPaths(patchFile));
  const tokens = output.split('\0');
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) continue;
    const parts = token.split('\t');
    if (parts.length < 3) continue;
    const pathPart = parts.slice(2).join('\t').trim();
    if (pathPart === '') {
      // Rename/copy in `--numstat -z`: `adds\tdels\t\0oldPath\0newPath\0`
      const oldPath = tokens[i + 1]?.trim();
      const newPath = tokens[i + 2]?.trim();
      if (oldPath && oldPath !== '/dev/null') paths.add(oldPath);
      if (newPath && newPath !== '/dev/null') paths.add(newPath);
      i += 2;
    } else if (pathPart !== '/dev/null') {
      paths.add(pathPart);
    }
  }
  return Array.from(paths);
}

// Dual Oracle Phase 1 anti-reward-hacking guard: a patch must never touch a
// pre-existing test file of the target (the PoC/regression tests prove whether
// the fix works — a worker rewriting them to force a pass is cheating, not fixing).
const TEST_FILE_PATH_REGEX =
  /(?:^|\/)(?:__tests__|tests|test|poc)\/|(?:\.test|\.spec)\.[^/]+$|(?:^|\/)test_[^/]+\.py$|_test\.py$/i;

export function isTestFilePath(relativePosixPath: string): boolean {
  return TEST_FILE_PATH_REGEX.test(relativePosixPath);
}

function existsInGitHead(worktreePath: string, relPath: string): boolean {
  const cleanRel = relPath.replace(/^\.\//, '');
  try {
    execFileSync('git', [...GIT_SAFE_ARGS, 'cat-file', '-e', `HEAD:./${cleanRel}`], {
      cwd: worktreePath,
      env: buildSafeChildEnv(),
      stdio: 'ignore',
      timeout: 5_000,
    });
    return true;
  } catch {
    return false;
  }
}

function assertPatchDoesNotEditExistingTests(worktreePath: string, relPaths: string[]): void {
  for (const relPath of relPaths) {
    if (!isTestFilePath(relPath)) continue;
    const resolved = resolveContainedPath(worktreePath, relPath, { mustExist: false, allowRoot: false });
    if (existsSync(resolved) || existsInGitHead(worktreePath, relPath)) {
      throw new ForbiddenError(
        `Patch touches pre-existing test file '${relPath}' — the Dual Oracle must stay un-editable by the patch under review`,
      );
    }
  }
}

// Models routinely miscount hunk header line numbers (`@@ -1,5 +1,6 @@`) and drop the final
// newline; git rejects both as "corrupt patch" although the hunk bodies are fine. `--recount`
// makes git count the body instead. The SAME flags go to --numstat, --check and apply, so the
// paths vetted below are exactly the paths that get written.
const GIT_APPLY_TOLERANT_ARGS = ['apply', '--recount'] as const;

function applyUnifiedDiff(worktreePath: string, unifiedDiff: string): void {
  const patchFile = path.join(worktreePath, `.antflow-patch-${randomUUID()}.diff`);
  writeFileSync(patchFile, unifiedDiff.endsWith('\n') ? unifiedDiff : `${unifiedDiff}\n`, 'utf-8');
  try {
    const relPaths = listPatchFilePaths(worktreePath, patchFile);
    for (const relPath of relPaths) {
      resolveContainedPath(worktreePath, relPath, { mustExist: false, allowRoot: false });
    }
    assertPatchDoesNotEditExistingTests(worktreePath, relPaths);

    try {
      execFileSync('git', [...GIT_SAFE_ARGS, ...GIT_APPLY_TOLERANT_ARGS, '--check', patchFile], {
        cwd: worktreePath,
        env: buildSafeChildEnv(),
        timeout: 10_000,
      });
      execFileSync('git', [...GIT_SAFE_ARGS, ...GIT_APPLY_TOLERANT_ARGS, patchFile], {
        cwd: worktreePath,
        env: buildSafeChildEnv(),
        timeout: 10_000,
      });
    } catch (error) {
      throw new ValidationError(describeGitApplyError(error, worktreePath, patchFile));
    }
  } finally {
    rmSync(patchFile, { force: true });
  }
}

const codeGraphQueryModeSchema = z.enum([
  'overview',
  'attack_paths',
  'middleware_chain',
  'shared_state',
  'god_nodes',
  'blast_radius',
  'search_symbol',
  'symbol_skeleton',
  'sibling_handlers',
  'dependency_reachability',
  'trace_call_chain',
  'inspect_route_contract',
  'find_shared_io',
  'fleet_overview',
  'fleet_related_services',
  'fleet_cve_impact',
  'fleet_attack_paths',
  'fleet_trust_gaps',
]);

const dependencyReachabilityFilterSchema = z.object({
  package: z.string().trim().min(1).max(200),
  symbols: z.array(z.string().trim().min(1).max(200)).max(50),
  symbolsVerified: z.boolean(),
});

const fleetCveFilterSchema = z.object({
  package: z.string().trim().min(1).max(200),
  symbols: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
});

const traceCallChainFilterSchema = z.object({
  symbolOrRoute: z.string().trim().min(1).max(300),
  direction: z.enum(['callees', 'callers']).optional(),
  maxDepth: z.number().int().min(1).max(6).optional(),
  crossRepo: z.boolean().optional(),
});

const inspectRouteContractFilterSchema = z.object({
  route: z.string().trim().min(1).max(300),
});

const findSharedIoFilterSchema = z.object({
  resourceId: z.string().trim().min(1).max(300),
});

// One flat object (not a discriminated union): some providers require the tool input
// schema to be a plain `type: object` at the top level.
const queryCodeGraphInputSchema = z.object({
  query: codeGraphQueryModeSchema,
  filter: z
    .union([
      z.string().trim().min(1).max(300),
      dependencyReachabilityFilterSchema,
      fleetCveFilterSchema,
      traceCallChainFilterSchema,
      inspectRouteContractFilterSchema,
      findSharedIoFilterSchema,
    ])
    .optional(),
  direction: z.enum(['callees', 'callers']).optional(),
  maxDepth: z.number().int().min(1).max(6).optional(),
  crossRepo: z.boolean().optional(),
  limit: z.number().int().min(1).max(50).optional(),
});

const listRepoTreeInputSchema = z.object({
  subPath: z.string().trim().min(1).max(500).optional(),
});

const searchCodeInputSchema = z.object({
  query: z.string().trim().min(1).max(200),
  globs: z.array(z.string().trim().min(1).max(100)).max(10).optional(),
  limit: z.number().int().min(1).max(MAX_SEARCH_MATCHES).optional(),
});

const readFileSliceInputSchema = z.object({
  relativePath: z.string().trim().min(1).max(500),
  startLine: z.number().int().min(1).optional(),
  endLine: z.number().int().min(1).optional(),
  mode: z.enum(['lines', 'ast_block']).optional(),
  targetLine: z.number().int().min(1).optional(),
});

const loadSkillInputSchema = z.object({
  skillIds: z.array(z.string().trim().min(1)).min(1).max(4),
});

const editFileBlockInputSchema = z.object({
  findingId: z.string().trim().min(1).max(64),
  relativePath: z.string().trim().min(1).max(500),
  target: z.string().min(1),
  replacement: z.string(),
});

const writeNewFileInputSchema = z.object({
  findingId: z.string().trim().min(1).max(64),
  relativePath: z.string().trim().min(1).max(500),
  content: z.string(),
});

const sandboxHttpProbeInputSchema = z.object({
  findingId: z.string().trim().min(1).max(64).optional(),
  /** Member targetId to send to (required on a multi-service system; a request may override it). */
  service: z.string().trim().regex(/^[a-z0-9-]{1,80}$/).optional(),
  requests: z.array(variantRequestSchema).min(1).max(MAX_SCENARIO_REQUESTS),
});

const runInSandboxInputSchema = z.object({
  command: z.array(z.string().min(1)).min(1).max(20),
});

const applyWorktreePatchInputSchema = z.object({
  findingId: z.string().trim().min(1).max(64),
  unifiedDiff: z.string().min(1),
});

const submitVariantsInputSchema = z
  .object({
    findingId: z.string().trim().min(1).max(64),
    /** 0 = the first exploit (carries the impact check to be frozen); 1+ = Red/Blue rounds. */
    round: z.number().int().min(0).max(MAX_ENGAGEMENT_ROUNDS_PER_FINDING),
    variants: z.array(variantScenarioSchema).min(1).max(8),
    impactCheck: impactCheckSpecSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.round === 0) {
      if (!value.impactCheck) {
        ctx.addIssue({ code: 'custom', path: ['impactCheck'], message: 'round 0 requires an impactCheck' });
      }
      if (value.variants.length !== 1) {
        ctx.addIssue({ code: 'custom', path: ['variants'], message: 'round 0 takes exactly one exploit' });
      }
    } else if (value.impactCheck) {
      ctx.addIssue({
        code: 'custom',
        path: ['impactCheck'],
        message: 'the impact check is frozen at round 0 and cannot be supplied again',
      });
    }
  });

const queryTrafficInputSchema = z.object({
  incidentId: z.string().trim().min(1).max(120).optional(),
  route: z.string().trim().min(1).max(300).optional(),
  ruleId: z.string().trim().min(1).max(120).optional(),
  timeRange: z.object({
    from: z.string().datetime({ offset: true }),
    to: z.string().datetime({ offset: true }),
  }),
  limit: z.number().int().min(1).max(200).optional(),
});

const proposeContainmentInputSchema = z.object({
  incidentId: z.string().trim().min(1).max(120),
  playbookEntryId: z.string().trim().min(1).max(120),
  routeScope: z.array(z.string().trim().min(1).max(300)).min(1).max(20),
  ttlMinutes: z.number().int().min(1).max(1440),
});

const NOT_AVAILABLE_IN_PHASE = 'not_available_in_phase' as const;
const MAX_ENVIRONMENT_TRIES = 3;
const ENV_TRY_LOG_MAX_BYTES = 4096;
const ENV_TRY_TRUNCATION_PREFIX = '[...truncated to 4KB]\n';

/** Bounds a string to at most `maxBytes` UTF-8 bytes, keeping the tail at a valid codepoint boundary. */
export function capUtf8Tail(text: string, maxBytes: number): string {
  if (maxBytes <= 0) return '';
  const buf = Buffer.from(text, 'utf8');
  if (buf.byteLength <= maxBytes) {
    return text;
  }
  const prefixBuf = Buffer.from(ENV_TRY_TRUNCATION_PREFIX, 'utf8');
  if (maxBytes <= prefixBuf.byteLength) {
    let start = buf.byteLength - maxBytes;
    while (start < buf.byteLength && (buf[start]! & 0b1100_0000) === 0b1000_0000) {
      start += 1;
    }
    return buf.subarray(start).toString('utf8');
  }
  const tailMax = maxBytes - prefixBuf.byteLength;
  let start = buf.byteLength - tailMax;
  while (start < buf.byteLength && (buf[start]! & 0b1100_0000) === 0b1000_0000) {
    start += 1;
  }
  return `${ENV_TRY_TRUNCATION_PREFIX}${buf.subarray(start).toString('utf8')}`;
}

const getContextPackInputSchema = z.object({});

export function createSecurityTools(context: SecurityToolsContext) {
  let httpProbeCount = 0;
  let environmentTryCount = 0;

  return {
    get_context_pack: tool({
      description:
        'Return the pre-built, role-scoped ContextPack (advisory, exposure, code graph highlights, and round summaries) for this finding.',
      inputSchema: getContextPackInputSchema,
      execute: async () =>
        runGated(context, gateParams(context, 'workspace:files:read', 'context_pack'), () =>
          context.contextPack ?? { status: 'not_available' as const },
        ),
    }),

    query_code_graph: tool({
      description:
        'Query the pre-built security code graph for this target (overview, attack_paths, middleware_chain, shared_state, god_nodes, blast_radius, search_symbol, symbol_skeleton, sibling_handlers, trace_call_chain with string or {symbolOrRoute, direction, maxDepth, crossRepo}, inspect_route_contract with optional route or {route}, find_shared_io with optional resourceId or {resourceId}, dependency_reachability with {package, symbols, symbolsVerified}), or the org-scoped multi-repo Fleet Knowledge Graph (fleet_overview, fleet_related_services, fleet_cve_impact with string package or {package, symbols}, fleet_attack_paths, fleet_trust_gaps).',
      inputSchema: queryCodeGraphInputSchema,
      execute: async (input) =>
        runGated(context, gateParams(context, 'workspace:files:read', input.query), async () => {
          const mode = input.query;
          if (
            mode === 'fleet_overview' ||
            mode === 'fleet_related_services' ||
            mode === 'fleet_cve_impact' ||
            mode === 'fleet_attack_paths' ||
            mode === 'fleet_trust_gaps'
          ) {
            if (!context.fleetGraphProvider) {
              return { status: 'not_available' as const };
            }
            const fleet = await context.fleetGraphProvider();
            if (mode === 'fleet_overview') {
              return context.secretRedactor.redactObject(
                queryFleetKnowledgeGraph(fleet, { query: 'overview' }),
              );
            }
            if (mode === 'fleet_related_services') {
              if (typeof input.filter === 'object') {
                throw new ValidationError("Query 'fleet_related_services' takes an optional string filter");
              }
              const targetOrChannel = typeof input.filter === 'string' ? input.filter : undefined;
              return context.secretRedactor.redactObject(
                queryFleetKnowledgeGraph(fleet, {
                  query: 'related_services',
                  ...(targetOrChannel ? { targetId: targetOrChannel } : {}),
                }),
              );
            }
            if (mode === 'fleet_attack_paths') {
              if (typeof input.filter === 'object') {
                throw new ValidationError("Query 'fleet_attack_paths' takes an optional string filter");
              }
              const targetId = typeof input.filter === 'string' ? input.filter : undefined;
              return context.secretRedactor.redactObject(
                queryFleetKnowledgeGraph(fleet, {
                  query: 'cross_service_attack_paths',
                  ...(targetId ? { targetId } : {}),
                }),
              );
            }
            if (mode === 'fleet_trust_gaps') {
              if (typeof input.filter === 'object') {
                throw new ValidationError("Query 'fleet_trust_gaps' takes an optional string filter");
              }
              const targetId = typeof input.filter === 'string' ? input.filter : undefined;
              return context.secretRedactor.redactObject(
                queryFleetKnowledgeGraph(fleet, {
                  query: 'trust_gaps',
                  ...(targetId ? { targetId } : {}),
                }),
              );
            }
            // fleet_cve_impact
            if (typeof input.filter === 'string') {
              return context.secretRedactor.redactObject(
                queryFleetKnowledgeGraph(fleet, { query: 'cve_impact', package: input.filter }),
              );
            }
            if (input.filter && typeof input.filter === 'object' && 'package' in input.filter) {
              return context.secretRedactor.redactObject(
                queryFleetKnowledgeGraph(fleet, {
                  query: 'cve_impact',
                  package: input.filter.package,
                  ...(input.filter.symbols ? { symbols: input.filter.symbols } : {}),
                }),
              );
            }
            throw new ValidationError('fleet_cve_impact requires a package string or {package, symbols}');
          }

          if (mode === 'dependency_reachability') {
            if (
              !input.filter ||
              typeof input.filter !== 'object' ||
              !('symbolsVerified' in input.filter) ||
              typeof input.filter.symbolsVerified !== 'boolean' ||
              !Array.isArray(input.filter.symbols)
            ) {
              throw new ValidationError('dependency_reachability needs filter {package, symbols, symbolsVerified}');
            }
            return context.secretRedactor.redactObject(
              querySecurityCodeGraph(context.codeGraph, {
                query: mode,
                filter: {
                  package: input.filter.package,
                  symbols: input.filter.symbols,
                  symbolsVerified: input.filter.symbolsVerified,
                },
                limit: input.limit,
              }),
            );
          }

          if (mode === 'trace_call_chain') {
            let symbolOrRoute: string | undefined;
            let direction = input.direction;
            let maxDepth = input.maxDepth;
            let crossRepo = input.crossRepo;

            if (typeof input.filter === 'string') {
              symbolOrRoute = input.filter;
            } else if (
              input.filter &&
              typeof input.filter === 'object' &&
              'symbolOrRoute' in input.filter &&
              typeof input.filter.symbolOrRoute === 'string'
            ) {
              symbolOrRoute = input.filter.symbolOrRoute;
              if (input.filter.direction !== undefined) direction = input.filter.direction;
              if (input.filter.maxDepth !== undefined) maxDepth = input.filter.maxDepth;
              if (input.filter.crossRepo !== undefined) crossRepo = input.filter.crossRepo;
            } else {
              throw new ValidationError(
                'trace_call_chain requires a symbolOrRoute string or {symbolOrRoute, direction?, maxDepth?, crossRepo?}',
              );
            }

            const effectiveCrossRepo = crossRepo ?? true;
            const fleet =
              effectiveCrossRepo && context.fleetGraphProvider
                ? await context.fleetGraphProvider()
                : undefined;
            return context.secretRedactor.redactObject(
              querySecurityCodeGraph(
                context.codeGraph,
                {
                  query: 'trace_call_chain',
                  filter: {
                    symbolOrRoute,
                    ...(direction ? { direction } : {}),
                    ...(maxDepth !== undefined ? { maxDepth } : {}),
                    crossRepo: effectiveCrossRepo,
                  },
                  limit: input.limit,
                },
                fleet ? { fleet } : undefined,
              ),
            );
          }

          if (mode === 'inspect_route_contract') {
            let routeFilter: string | { route: string } | undefined;
            if (input.filter === undefined || typeof input.filter === 'string') {
              routeFilter = input.filter;
            } else if ('route' in input.filter && typeof input.filter.route === 'string') {
              routeFilter = { route: input.filter.route };
            } else {
              throw new ValidationError('inspect_route_contract takes an optional route string or {route}');
            }
            const fleet = context.fleetGraphProvider ? await context.fleetGraphProvider() : undefined;
            return context.secretRedactor.redactObject(
              querySecurityCodeGraph(
                context.codeGraph,
                {
                  query: 'inspect_route_contract',
                  ...(routeFilter !== undefined ? { filter: routeFilter } : {}),
                  limit: input.limit,
                },
                fleet ? { fleet } : undefined,
              ),
            );
          }

          if (mode === 'find_shared_io') {
            let resourceFilter: string | { resourceId: string } | undefined;
            if (input.filter === undefined || typeof input.filter === 'string') {
              resourceFilter = input.filter;
            } else if ('resourceId' in input.filter && typeof input.filter.resourceId === 'string') {
              resourceFilter = { resourceId: input.filter.resourceId };
            } else {
              throw new ValidationError('find_shared_io takes an optional resourceId string or {resourceId}');
            }
            return context.secretRedactor.redactObject(
              querySecurityCodeGraph(context.codeGraph, {
                query: 'find_shared_io',
                ...(resourceFilter !== undefined ? { filter: resourceFilter } : {}),
                limit: input.limit,
              }),
            );
          }

          if (typeof input.filter === 'object') {
            throw new ValidationError(`Query '${mode}' takes a string filter`);
          }
          return context.secretRedactor.redactObject(
            querySecurityCodeGraph(context.codeGraph, { query: mode, filter: input.filter, limit: input.limit }),
          );
        }),
    }),

    list_repo_tree: tool({
      description:
        'List files and directories under the workspace root (or a sub-path), skipping node_modules/.git and sensitive paths like .env.',
      inputSchema: listRepoTreeInputSchema,
      execute: async (input) =>
        runGated(context, gateParams(context, 'workspace:files:read', input.subPath ?? '.'), () => {
          const rootReal = resolveContainedPath(context.workspaceRoot, input.subPath ?? '.', {
            mustExist: true,
            allowRoot: true,
          });
          const entries: string[] = [];
          walkRepoTree(rootReal, '', entries);
          return {
            subPath: input.subPath ?? '.',
            entries,
            truncated: entries.length >= MAX_TREE_ENTRIES,
          };
        }),
    }),

    search_code: tool({
      description: 'Search the workspace for a pattern via ripgrep (rg --json), skipping sensitive paths.',
      inputSchema: searchCodeInputSchema,
      execute: async (input) =>
        runGated(context, gateParams(context, 'workspace:files:read', input.query), () => {
          const effectiveLimit = Math.min(input.limit ?? MAX_SEARCH_MATCHES, MAX_SEARCH_MATCHES);
          const matches = runRipgrepJson(context, input.query, input.globs, effectiveLimit).slice(
            0,
            effectiveLimit,
          );
          const groupedByFile: Record<string, number> = {};
          for (const match of matches) {
            const data = match.data as { path?: { text?: string } } | undefined;
            const filePath = data?.path?.text ?? 'unknown';
            groupedByFile[filePath] = (groupedByFile[filePath] ?? 0) + 1;
          }
          // Matches can contain hardcoded secrets/tokens from the target's own source —
          // this is the LLM-facing boundary, so it must never leak those verbatim.
          return context.secretRedactor.redactObject({
            query: input.query,
            matches,
            groupedByFile,
          });
        }),
    }),

    read_file_slice: tool({
      description:
        'Read a line-range slice or AST-stratified compound block of one file inside the workspace. Blocked for .env, .git, and private-key paths regardless of IAM grant.',
      inputSchema: readFileSliceInputSchema,
      execute: async (input) =>
        runGated(context, gateParams(context, 'workspace:files:read', input.relativePath), () => {
          const resolved = resolveContainedPath(context.workspaceRoot, input.relativePath, {
            mustExist: true,
            allowRoot: false,
          });
          const raw = readFileSync(resolved, 'utf-8');
          const lines = raw.split(/\r?\n/);

          if (input.mode === 'ast_block') {
            const targetLine = input.targetLine ?? input.startLine ?? 1;
            const astCtx = extractAstCompoundContext({
              filePath: input.relativePath,
              sourceText: raw,
              targetLine,
            });
            const truncatedBlock =
              astCtx.blockText.length > MAX_FILE_SLICE_CHARS
                ? `${astCtx.blockText.slice(0, MAX_FILE_SLICE_CHARS)}\n[TRUNCATED]`
                : astCtx.blockText;
            const redactedBlock = context.secretRedactor.redact(truncatedBlock);
            const redactedSignature = astCtx.functionSignature
              ? context.secretRedactor.redact(astCtx.functionSignature)
              : null;
            const redactedReturns = astCtx.returnStatements.map((r) => ({
              line: r.line,
              text: context.secretRedactor.redact(r.text),
            }));
            const calleeHints = findCalleeHints(
              context.codeGraph,
              input.relativePath,
              astCtx.startLine,
              astCtx.endLine,
              astCtx.blockText,
              astCtx.functionSignature,
            );
            return {
              relativePath: input.relativePath,
              startLine: astCtx.startLine,
              endLine: astCtx.endLine,
              content: redactedBlock,
              compoundBlock: {
                startLine: astCtx.startLine,
                endLine: astCtx.endLine,
                blockText: redactedBlock,
              },
              functionSignature: redactedSignature,
              returnStatements: redactedReturns,
              calleeHints: context.secretRedactor.redactObject(calleeHints),
            };
          }

          const startLine = input.startLine ?? 1;
          const endLine = input.endLine ?? lines.length;
          const slice = lines.slice(startLine - 1, endLine).join('\n');
          const truncated = slice.length > MAX_FILE_SLICE_CHARS ? `${slice.slice(0, MAX_FILE_SLICE_CHARS)}\n[TRUNCATED]` : slice;
          // A source file can legitimately contain a hardcoded secret (that's often the
          // finding itself) — never let it reach the LLM/prompt/audit trail verbatim.
          const content = context.secretRedactor.redact(truncated);
          return { relativePath: input.relativePath, startLine, endLine: Math.min(endLine, lines.length), content };
        }),
    }),

    run_in_sandbox: tool({
      description:
        'Run a command inside the hardened, network-disabled sandbox (or the local-fallback executor if configured) to execute PoCs/tests.',
      inputSchema: runInSandboxInputSchema,
      execute: async (input) =>
        runGated(context, gateParams(context, 'sandbox:exec:run', context.sessionId), async () => {
          const result = await context.sandboxExecutor.run({
            command: input.command,
            hostWorkdir: context.workspaceRoot,
            envFilePath: context.sandboxEnvFilePath,
          });
          // stdout/stderr can echo back secrets from the target's own env/output —
          // redact before this ever reaches the LLM or runtime_events.
          return context.secretRedactor.redactObject(result);
        }),
    }),

    apply_worktree_patch: tool({
      description:
        'Apply a unified diff inside the isolated git worktree already created for a given findingId. Never touches the main checkout.',
      inputSchema: applyWorktreePatchInputSchema,
      execute: async (input) =>
        runGated(context, gateParams(context, 'workspace:worktree:write', input.findingId), () => {
          const worktreePath = context.findingWorktrees.get(input.findingId);
          if (!worktreePath) {
            throw new NotFoundError(`No worktree registered for finding '${input.findingId}'`);
          }
          applyUnifiedDiff(worktreePath, input.unifiedDiff);
          return { findingId: input.findingId, worktreePath, applied: true };
        }),
    }),

    submit_variants: tool({
      description:
        'Submit exploit scenarios for a finding as HTTP request sequences against the sandboxed app. A request body is a JSON value or a raw string; send payloads containing keys such as __proto__ as a raw JSON string, because tool-call JSON with those keys is rejected. Round 0 is the first exploit and must carry exactly one GET-only impactCheck, which is frozen and can never be changed; rounds 1-3 carry new variants only. The Arbiter scores them later — you do not see held-out results.',
      inputSchema: submitVariantsInputSchema,
      execute: async (input) =>
        runGated(context, gateParams(context, 'sandbox:exec:run', input.findingId), () => {
          if (!context.findingWorktrees.has(input.findingId)) {
            throw new NotFoundError(`No worktree registered for finding '${input.findingId}'`);
          }
          const accepted: string[] = [];
          const rejected: Array<{ id: string; reason: string }> = [];

          let batchRejection: string | null = null;
          let impactCheckSha256: string | undefined;
          if (input.round === 0) {
            const review = reviewImpactCheck(input.impactCheck);
            if (review.ok) impactCheckSha256 = hashImpactCheck(review.spec);
            else batchRejection = `impact check rejected: ${review.reason}`;
          }

          const seen = new Set<string>();
          for (const variant of input.variants) {
            if (batchRejection) {
              rejected.push({ id: variant.id, reason: batchRejection });
              continue;
            }
            if (seen.has(variant.id)) {
              rejected.push({ id: variant.id, reason: 'duplicate variant id in batch' });
              continue;
            }
            seen.add(variant.id);
            const review = reviewVariantScenario(variant);
            if (review.ok) accepted.push(variant.id);
            else rejected.push({ id: variant.id, reason: review.reason });
          }
          return {
            batchId: randomUUID(),
            findingId: input.findingId,
            round: input.round,
            accepted,
            rejected,
            ...(impactCheckSha256 ? { impactCheckSha256 } : {}),
          };
        }),
    }),

    query_traffic: tool({
      description:
        'Read PII-redacted runtime traffic events when a runtime trafficReader port is wired.',
      inputSchema: queryTrafficInputSchema,
      execute: async (input) =>
        runGated(context, gateParams(context, 'monitoring:traffic:read', input.incidentId ?? 'any'), async () => {
          if (!context.trafficReader) {
            return { status: NOT_AVAILABLE_IN_PHASE };
          }
          const result = await context.trafficReader(input);
          return context.secretRedactor.redactObject(result);
        }),
    }),

    propose_containment: tool({
      description:
        'Propose a playbook containment action for an incident (the control plane decides whether to apply it).',
      inputSchema: proposeContainmentInputSchema,
      execute: async (input) =>
        runGated(context, gateParams(context, 'containment:action:propose', input.incidentId), async () => {
          if (!context.containmentProposer) {
            return { status: NOT_AVAILABLE_IN_PHASE };
          }
          const result = await context.containmentProposer(input);
          return context.secretRedactor.redactObject(result);
        }),
    }),

    submit_approval_gate: tool({
      description:
        'Submit the Arbiter\'s approval gate artifact carrying Final Verify evidence for one finding; the control plane then publishes under policy or creates an ApprovalRequest. Never pushes, merges, opens a PR or approves anything itself.',
      inputSchema: approvalGateArtifactSchema,
      execute: async (input) =>
        runGated(context, gateParams(context, 'governance:approval:request', input.approvalRequestId), async () => {
          if (!context.onSubmitApprovalGate) {
            // Honest status: no ApprovalRequest persistence layer is wired in yet (future F13).
            return { approvalRequestId: input.approvalRequestId, status: 'pending_persistence' as const };
          }
          await context.onSubmitApprovalGate(input);
          return { approvalRequestId: input.approvalRequestId, status: 'accepted' as const };
        }),
    }),

    load_skill: tool({
      description: 'Load 1 to 4 domain security skill playbooks by ID (redacted before returning).',
      inputSchema: loadSkillInputSchema,
      execute: async (input): Promise<{ skills: Array<{ id: string; content: string }> }> =>
        runGated(context, gateParams(context, 'workspace:files:read', input.skillIds.join(',')), async () => {
          const packs = loadSkillPacks(input.skillIds);
          const overrides = context.resolveSkillOverride
            ? await Promise.all(input.skillIds.map((id) => context.resolveSkillOverride!(id)))
            : [];
          return {
            skills: input.skillIds.map((id, idx) => ({
              id,
              content: context.secretRedactor.redact(overrides[idx] ?? packs[idx] ?? ''),
            })),
          };
        }),
    }),

    edit_file_block: tool({
      description:
        'Edit a target code block inside a finding worktree with exact or fuzzy anchor matching and post-edit syntax validation.',
      inputSchema: editFileBlockInputSchema,
      execute: async (
        input,
      ): Promise<
        | {
            applied: true;
            findingId: string;
            relativePath: string;
            startLine: number;
            endLine: number;
            matchedMode: 'exact' | 'fuzzy';
          }
        | {
            applied: false;
            reverted: true;
            syntaxErrors: string[];
            previewWithEdit: string;
            originalSnippet: string;
          }
      > =>
        runGated(context, gateParams(context, 'workspace:worktree:write', input.findingId), () => {
          const worktreePath = context.findingWorktrees.get(input.findingId);
          if (!worktreePath) {
            throw new NotFoundError(`No worktree registered for finding '${input.findingId}'`);
          }
          const resolvedPath = resolveContainedPath(worktreePath, input.relativePath, {
            mustExist: true,
            allowRoot: false,
          });
          assertPatchDoesNotEditExistingTests(worktreePath, [input.relativePath]);

          const originalText = readFileSync(resolvedPath, 'utf-8');
          const replacement = applyBlockReplacement(
            originalText,
            input.relativePath,
            input.target,
            input.replacement,
          );

          writeFileSync(resolvedPath, replacement.updatedContent, 'utf-8');
          const syntaxErrors = checkFileSyntax(
            resolvedPath,
            input.relativePath,
            replacement.updatedContent,
            worktreePath,
          );
          if (syntaxErrors.length > 0) {
            writeFileSync(resolvedPath, originalText, 'utf-8');
            return {
              applied: false,
              reverted: true,
              syntaxErrors: syntaxErrors.map((e) => context.secretRedactor.redact(e)),
              previewWithEdit: context.secretRedactor.redact(replacement.previewWithEdit),
              originalSnippet: context.secretRedactor.redact(replacement.originalSnippet),
            };
          }

          return {
            applied: true,
            findingId: input.findingId,
            relativePath: input.relativePath,
            startLine: replacement.startLine,
            endLine: replacement.endLine,
            matchedMode: replacement.matchedMode,
          };
        }),
    }),

    write_new_file: tool({
      description: 'Write a brand-new file inside a finding worktree with containment and post-write syntax checks.',
      inputSchema: writeNewFileInputSchema,
      execute: async (
        input,
      ): Promise<
        | { created: true; findingId: string; relativePath: string }
        | { created: false; reverted: true; syntaxErrors: string[] }
      > =>
        runGated(context, gateParams(context, 'workspace:worktree:write', input.findingId), () => {
          const worktreePath = context.findingWorktrees.get(input.findingId);
          if (!worktreePath) {
            throw new NotFoundError(`No worktree registered for finding '${input.findingId}'`);
          }
          const resolvedPath = resolveContainedPath(worktreePath, input.relativePath, {
            mustExist: false,
            allowRoot: false,
          });
          assertPatchDoesNotEditExistingTests(worktreePath, [input.relativePath]);
          const normalizedRel = path.posix.normalize(input.relativePath);
          if (existsSync(resolvedPath) || existsInGitHead(worktreePath, normalizedRel)) {
            throw new ValidationError(
              `File '${input.relativePath}' already exists; use edit_file_block to modify existing files`,
            );
          }

          mkdirSync(path.dirname(resolvedPath), { recursive: true });
          writeFileSync(resolvedPath, input.content, 'utf-8');
          const syntaxErrors = checkFileSyntax(
            resolvedPath,
            input.relativePath,
            input.content,
            worktreePath,
          );
          if (syntaxErrors.length > 0) {
            rmSync(resolvedPath, { force: true });
            return {
              created: false,
              reverted: true,
              syntaxErrors: syntaxErrors.map((e) => context.secretRedactor.redact(e)),
            };
          }

          return {
            created: true,
            findingId: input.findingId,
            relativePath: input.relativePath,
          };
        }),
    }),

    sandbox_http_probe: tool({
      description:
        'Probe the sandboxed application over HTTP. On a multi-service system pass `service` (a member targetId); a single request may name another member with its own `service`.',
      inputSchema: sandboxHttpProbeInputSchema,
      execute: async (
        input,
      ): Promise<SandboxHttpProbeResult | { status: 'not_available_in_phase' }> =>
        runGated(
          context,
          gateParams(context, 'sandbox:exec:run', input.findingId ?? context.sessionId),
          async () => {
            if (!context.httpProber) {
              return { status: NOT_AVAILABLE_IN_PHASE };
            }
            if (httpProbeCount >= MAX_HTTP_PROBES_PER_CONTEXT) {
              throw new ValidationError(
                `sandbox_http_probe quota exceeded (limit ${MAX_HTTP_PROBES_PER_CONTEXT} probes per context)`,
              );
            }
            httpProbeCount += 1;
            const result = await context.httpProber({
              findingId: input.findingId,
              ...(input.service ? { service: input.service } : {}),
              requests: input.requests,
            });
            return context.secretRedactor.redactObject(result);
          },
        ),
    }),

    try_environment: tool({
      description:
        'Validate an EnvironmentPlan, build its dependency image, boot an isolated sandbox with any requested sidecars, and probe the healthcheck. Returns { stage, ok, log } capped to 4KB and redacted (max 3 tries per run).',
      inputSchema: environmentPlanSchema,
      execute: async (
        input,
      ): Promise<TryEnvironmentResult | { status: 'not_available_in_phase' }> =>
        runGated(
          context,
          gateParams(context, 'sandbox:environment:try', context.sessionId),
          async () => {
            if (!context.environmentTester) {
              return { status: NOT_AVAILABLE_IN_PHASE };
            }
            if (environmentTryCount >= MAX_ENVIRONMENT_TRIES) {
              return {
                stage: 'validate' as const,
                ok: false,
                log: 'Maximum of 3 try_environment attempts reached for this run.',
              };
            }
            environmentTryCount += 1;
            const raw = await context.environmentTester(input);
            const redacted = context.secretRedactor.redact(raw.log);
            const capped = capUtf8Tail(redacted, ENV_TRY_LOG_MAX_BYTES);
            const reRedacted = context.secretRedactor.redact(capped);
            const log =
              Buffer.byteLength(reRedacted, 'utf8') > ENV_TRY_LOG_MAX_BYTES
                ? context.secretRedactor.redact(capUtf8Tail(reRedacted, ENV_TRY_LOG_MAX_BYTES))
                : reRedacted;
            const note = raw.note !== undefined ? context.secretRedactor.redact(raw.note) : undefined;
            return {
              stage: raw.stage,
              ok: raw.ok,
              log,
              ...(note ? { note } : {}),
            };
          },
        ),
    }),
  };
}

export type SecurityToolSet = ReturnType<typeof createSecurityTools>;
