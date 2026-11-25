import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { tool } from 'ai';
import { z } from 'zod';
import { ForbiddenError, NotFoundError, ValidationError } from '../../core/errors';
import type { Clock } from '../../core/security/ports';
import type { AuditRepository } from '../../core/audit/auditRepository';
import type { CapabilityGrantRepository } from '../../workers/capabilityGrant.repository';
import type { RequestContext } from '../../core/context';
import { GIT_SAFE_ARGS } from '../../targets/targetRegistry';
import { enforceWorkerGate } from '../guardrails/iamGate';
import { isBlockedSensitivePath, resolveContainedPath } from '../guardrails/pathContainment';
import { buildSafeChildEnv, type SecretRedactor } from '../guardrails/secretRedactor';
import type { SandboxExecutor } from './dockerSandbox';
import {
  queryFleetKnowledgeGraph,
  querySecurityCodeGraph,
  type FleetKnowledgeGraph,
  type SecurityCodeGraph,
} from '../code-graph';
import { approvalGateArtifactSchema, type ApprovalGateArtifact } from '../contracts/types';
import { impactCheckSpecSchema, MAX_ENGAGEMENT_ROUNDS_PER_FINDING, variantScenarioSchema } from '../contracts/incident';
import {
  hashImpactCheck,
  reviewImpactCheck,
  reviewVariantScenario,
} from '../adversarial/arbiter';

export interface SecurityToolsContext {
  orgId: string;
  workerId: string;
  sessionId: string;
  /** Real, already-git-managed repo or finding worktree root the read-only tools operate on. */
  workspaceRoot: string;
  codeGraph: SecurityCodeGraph;
  capabilityGrantRepository: CapabilityGrantRepository;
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
  execFileSyncFn?: typeof execFileSync;
}

function toRequestContext(context: SecurityToolsContext): RequestContext {
  return { orgId: context.orgId, actorId: context.workerId, correlationId: context.sessionId };
}

interface GateParams {
  actionScope: string;
  resourceScope: string;
  targetType: string;
  targetId: string;
}

/**
 * Derives the resourceScope from the tool's action domain rather than letting a
 * tool call pick its own — keeps every IAM decision anchored to one of the 3
 * concrete scopes the Dev Companion capability catalog already grants against
 * (workspace / sandbox:session / governance:session).
 */
function gateParams(context: SecurityToolsContext, actionScope: string, targetId: string): GateParams {
  const [domain] = actionScope.split(':');
  const resourceScope =
    domain === 'sandbox'
      ? `sandbox:session:${context.sessionId}`
      : domain === 'governance'
        ? `governance:session:${context.sessionId}`
        : domain === 'monitoring' || domain === 'containment'
          ? `${domain}:target:${targetId}`
          : `workspace:${context.workspaceRoot}`;
  return { actionScope, resourceScope, targetType: domain ?? 'unknown', targetId };
}

/**
 * Checks listEffectiveByWorker() + evaluateWorkerGrantDecision() (preserving deny
 * precedence) and always appends an audit_events row — success as well as denied,
 * so the trail is complete, not just a record of refusals.
 */
async function enforceIamGate(context: SecurityToolsContext, params: GateParams): Promise<void> {
  await enforceWorkerGate(
    {
      orgId: context.orgId,
      workerId: context.workerId,
      correlationId: context.sessionId,
      capabilityGrantRepository: context.capabilityGrantRepository,
      auditRepository: context.auditRepository,
      clock: context.clock,
    },
    params,
  );
}

/**
 * Runs the IAM gate, then the tool body. A ForbiddenError raised by the body itself
 * (e.g. pathContainment blocking .env even though the IAM grant said allow) is also
 * logged as a denial — the gate passing never implies the operation was safe.
 */
async function runGated<T>(context: SecurityToolsContext, params: GateParams, fn: () => Promise<T> | T): Promise<T> {
  await enforceIamGate(context, params);
  try {
    return await fn();
  } catch (error) {
    if (error instanceof ForbiddenError) {
      await context.auditRepository.append(toRequestContext(context), {
        workerId: context.workerId,
        action: params.actionScope,
        targetType: params.targetType,
        targetId: params.targetId,
        outcome: 'denied',
        evidence: { reason: 'blocked_after_grant', message: error.message },
      });
    }
    throw error;
  }
}

const MAX_TREE_ENTRIES = 2000;
const SKIPPED_DIR_NAMES = new Set(['node_modules', '.git', '.antflow-worktrees']);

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

const MAX_SEARCH_MATCHES = 200;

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
function listPatchFilePaths(worktreePath: string, patchFile: string): string[] {
  let output: string;
  try {
    output = execFileSync('git', [...GIT_SAFE_ARGS, ...GIT_APPLY_TOLERANT_ARGS, '--numstat', patchFile], {
      cwd: worktreePath,
      env: buildSafeChildEnv(),
      encoding: 'utf-8',
      timeout: 10_000,
    }) as string;
  } catch (error) {
    throw new ValidationError(describeGitApplyError(error, worktreePath, patchFile));
  }
  return output
    .split(/\r?\n/)
    .map((line) => line.split('\t').pop()?.trim())
    .filter((p): p is string => Boolean(p) && p !== '/dev/null');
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
  try {
    execFileSync('git', [...GIT_SAFE_ARGS, 'cat-file', '-e', `HEAD:${relPath}`], {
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
  'dependency_reachability',
  'fleet_overview',
  'fleet_related_services',
  'fleet_cve_impact',
  'fleet_attack_paths',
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

// One flat object (not a discriminated union): some providers require the tool input
// schema to be a plain `type: object` at the top level.
const queryCodeGraphInputSchema = z.object({
  query: codeGraphQueryModeSchema,
  filter: z
    .union([
      z.string().trim().min(1).max(200),
      dependencyReachabilityFilterSchema,
      fleetCveFilterSchema,
    ])
    .optional(),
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
const getContextPackInputSchema = z.object({});

export function createSecurityTools(context: SecurityToolsContext) {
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
        'Query the pre-built security code graph for this target (overview, attack_paths, middleware_chain, shared_state, god_nodes, blast_radius, search_symbol, dependency_reachability with {package, symbols, symbolsVerified}), or the org-scoped multi-repo Fleet Knowledge Graph (fleet_overview, fleet_related_services, fleet_cve_impact with string package or {package, symbols}, fleet_attack_paths).',
      inputSchema: queryCodeGraphInputSchema,
      execute: async (input) =>
        runGated(context, gateParams(context, 'workspace:files:read', input.query), async () => {
          const mode = input.query;
          if (
            mode === 'fleet_overview' ||
            mode === 'fleet_related_services' ||
            mode === 'fleet_cve_impact' ||
            mode === 'fleet_attack_paths'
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
              const targetOrChannel = typeof input.filter === 'string' ? input.filter : undefined;
              return context.secretRedactor.redactObject(
                queryFleetKnowledgeGraph(fleet, {
                  query: 'related_services',
                  ...(targetOrChannel ? { targetId: targetOrChannel } : {}),
                }),
              );
            }
            if (mode === 'fleet_attack_paths') {
              const targetId = typeof input.filter === 'string' ? input.filter : undefined;
              return context.secretRedactor.redactObject(
                queryFleetKnowledgeGraph(fleet, {
                  query: 'cross_service_attack_paths',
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
            return querySecurityCodeGraph(context.codeGraph, {
              query: mode,
              filter: {
                package: input.filter.package,
                symbols: input.filter.symbols,
                symbolsVerified: input.filter.symbolsVerified,
              },
              limit: input.limit,
            });
          }
          if (typeof input.filter === 'object') {
            throw new ValidationError(`Query '${mode}' takes a string filter`);
          }
          return querySecurityCodeGraph(context.codeGraph, { query: mode, filter: input.filter, limit: input.limit });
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
        runGated(context, gateParams(context, 'workspace:files:read', input.query), () =>
          // Matches can contain hardcoded secrets/tokens from the target's own source —
          // this is the LLM-facing boundary, so it must never leak those verbatim.
          context.secretRedactor.redactObject({
            query: input.query,
            matches: runRipgrepJson(context, input.query, input.globs, input.limit ?? 50),
          }),
        ),
    }),

    read_file_slice: tool({
      description:
        'Read a line-range slice of one file inside the workspace. Blocked for .env, .git, and private-key paths regardless of IAM grant.',
      inputSchema: readFileSliceInputSchema,
      execute: async (input) =>
        runGated(context, gateParams(context, 'workspace:files:read', input.relativePath), () => {
          const resolved = resolveContainedPath(context.workspaceRoot, input.relativePath, {
            mustExist: true,
            allowRoot: false,
          });
          const raw = readFileSync(resolved, 'utf-8');
          const lines = raw.split(/\r?\n/);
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
        'Read PII-redacted runtime traffic events. Not available in this phase: runtime monitoring ships later.',
      inputSchema: queryTrafficInputSchema,
      execute: async (input) =>
        runGated(context, gateParams(context, 'monitoring:traffic:read', input.incidentId ?? 'any'), () => ({
          status: NOT_AVAILABLE_IN_PHASE,
        })),
    }),

    propose_containment: tool({
      description:
        'Propose a playbook containment action for an incident (the control plane decides whether to apply it). Not available in this phase: containment ships later.',
      inputSchema: proposeContainmentInputSchema,
      execute: async (input) =>
        runGated(context, gateParams(context, 'containment:action:propose', input.incidentId), () => ({
          status: NOT_AVAILABLE_IN_PHASE,
        })),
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
  };
}

export type SecurityToolSet = ReturnType<typeof createSecurityTools>;
