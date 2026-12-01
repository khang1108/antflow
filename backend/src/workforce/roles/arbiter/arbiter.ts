import { createHash, randomUUID } from 'node:crypto';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { z } from 'zod';
import { resolveBackendSrcPath } from '../../../core/config/paths';
import { ForbiddenError, ValidationError } from '../../../core/errors';
import type { IncidentService } from '../../../workflow/incident/incidents.service';
import type { RequestContext } from '../../../core/context';
import {
  frozenImpactOracleSchema,
  impactCheckSpecSchema,
  MAX_SCENARIO_REQUESTS,
  MAX_SETUP_REQUESTS,
  variantRequestSchema,
  variantScenarioSchema,
  type FrozenImpactOracle,
  type ImpactCheckSpec,
  type VariantRequest,
  type VariantScenario,
} from '../../../contracts/incident';
import type { SecretRedactor } from '../../../engine/guardrails/secretRedactor';
import type { SandboxExecutor } from '../../../engine/sandbox/dockerSandbox';

const RUNNER_SOURCE_PATH = resolveBackendSrcPath('workforce', 'roles', 'arbiter', 'scenarioRunner.mjs');
const RUNNER_MARKER = 'ANTFLOW_SCENARIO_RESULT:';
const SCRATCH_DIR = '.antflow';
const MAX_PROBE_VALUE_CHARS = 2000;
const JSON_PATH_REGEX = /^\$?(?:\.[A-Za-z_][A-Za-z0-9_-]*|\[\d+\]|\['[^']*'\]|\["[^"]*"\])*$|^[A-Za-z_][A-Za-z0-9_-]*(?:\.[A-Za-z_][A-Za-z0-9_-]*|\[\d+\])*$/;
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost']);

// ---------------------------------------------------------------------------
// Impact check review + canonical form
// ---------------------------------------------------------------------------

export type ImpactCheckReview =
  | { ok: true; spec: ImpactCheckSpec }
  | { ok: false; reason: string };

/** A request path is only ever appended to the sandboxed app's own loopback origin. */
function pathProblem(value: string): string | null {
  if (/[\\\s\u0000-\u001f]/.test(value)) return 'path must not contain whitespace, backslashes or control characters';
  if (value.split(/[?#]/)[0]?.split('/').includes('..')) return 'path must not contain ".." segments';
  return null;
}

/**
 * Read-only review of an impact check spec: only GET probes against relative paths of the
 * sandboxed app, with a sane jsonPath and a bounded expected value. Pure — no I/O.
 */
export function reviewImpactCheck(rawSpec: unknown): ImpactCheckReview {
  const parsed = impactCheckSpecSchema.safeParse(rawSpec);
  if (!parsed.success) {
    return { ok: false, reason: parsed.error.issues.map((i) => i.message).join('; ') };
  }
  for (const probe of parsed.data.probes) {
    const problem = pathProblem(probe.path);
    if (problem) return { ok: false, reason: problem };
    if (!JSON_PATH_REGEX.test(probe.jsonPath)) {
      return { ok: false, reason: `unsupported jsonPath '${probe.jsonPath}'` };
    }
    if (JSON.stringify(probe.value ?? null).length > MAX_PROBE_VALUE_CHARS) {
      return { ok: false, reason: 'probe value is too large' };
    }
  }
  for (const probe of parsed.data.responseProbes ?? []) {
    if (probe.jsonPath !== undefined && !JSON_PATH_REGEX.test(probe.jsonPath)) {
      return { ok: false, reason: `unsupported jsonPath '${probe.jsonPath}'` };
    }
    if (JSON.stringify(probe.value ?? null).length > MAX_PROBE_VALUE_CHARS) {
      return { ok: false, reason: 'response probe value is too large' };
    }
  }
  return { ok: true, spec: parsed.data };
}

/**
 * A scenario can only show an impact defined on responses if it sends the probed request with at
 * least `minMatches` parallel copies. Pure; used to drop unfit variants before replay and to fail
 * closed (count as exploited) when one reaches the runner anyway.
 */
export function scenarioFitsImpactCheck(
  spec: Pick<ImpactCheckSpec, 'responseProbes'>,
  scenario: Pick<VariantScenario, 'requests'>,
): boolean {
  return (spec.responseProbes ?? []).every((probe) => {
    const request = scenario.requests[probe.requestIndex];
    return request !== undefined && (probe.minMatches ?? 1) <= (request.concurrency ?? 1);
  });
}

export type VariantScenarioReview =
  | { ok: true; scenario: VariantScenario }
  | { ok: false; reason: string };

/** Read-only review of one Red scenario: schema plus the same path rules as impact probes. Pure — no I/O. */
export function reviewVariantScenario(rawScenario: unknown): VariantScenarioReview {
  const parsed = variantScenarioSchema.safeParse(rawScenario);
  if (!parsed.success) {
    return { ok: false, reason: parsed.error.issues.map((i) => i.message).join('; ') };
  }
  for (const request of parsed.data.requests) {
    const problem = pathProblem(request.path);
    if (problem) return { ok: false, reason: problem };
  }
  return { ok: true, scenario: parsed.data };
}

export function stableStringify(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item ?? null)).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

/** Key-order independent JSON of the (defaults-applied) spec. */
export function canonicalizeImpactCheck(rawSpec: unknown): string {
  const review = reviewImpactCheck(rawSpec);
  if (!review.ok) throw new ValidationError(`Impact check rejected: ${review.reason}`);
  return stableStringify(review.spec);
}

export function hashImpactCheck(rawSpec: unknown): string {
  return createHash('sha256').update(canonicalizeImpactCheck(rawSpec), 'utf-8').digest('hex');
}

// ---------------------------------------------------------------------------
// Frozen oracle
// ---------------------------------------------------------------------------

export interface FreezeImpactOracleInput {
  findingId: string;
  spec: unknown;
  /** Impact check result on the clean (pre-exploit) app. Must be false. */
  clean: boolean;
  /** Impact check result after the exploit ran. Must be true. */
  exploited: boolean;
  nowIso: string;
}

/**
 * Freezes the impact check, but only once it has been seen to discriminate: false on the
 * clean app and true after the exploit. The script is the canonical spec, so its SHA-256
 * is what the IncidentService re-derives and what every later evaluation must match.
 */
export function freezeImpactOracle(input: FreezeImpactOracleInput): FrozenImpactOracle {
  if (input.clean !== false || input.exploited !== true) {
    throw new ValidationError(
      'Impact oracle can only be frozen when the check is false on the clean app and true after the exploit',
    );
  }
  const script = canonicalizeImpactCheck(input.spec);
  return frozenImpactOracleSchema.parse({
    findingId: input.findingId,
    script,
    scriptSha256: createHash('sha256').update(script, 'utf-8').digest('hex'),
    cleanResult: false,
    exploitedResult: true,
    frozenAt: input.nowIso,
  });
}

/**
 * Response probes of a frozen oracle, for filtering scenarios only (scoring re-verifies the hash).
 * An unreadable script yields none, so nothing is filtered and the scorer fails closed later.
 */
export function oracleResponseProbes(oracle: FrozenImpactOracle): Pick<ImpactCheckSpec, 'responseProbes'> {
  try {
    const parsed = impactCheckSpecSchema.safeParse(JSON.parse(oracle.script));
    return parsed.success ? { responseProbes: parsed.data.responseProbes } : {};
  } catch {
    return {};
  }
}

/** The frozen impact check, re-verified against its SHA-256. */
export function frozenOracleSpec(oracle: FrozenImpactOracle): ImpactCheckSpec {
  let parsed: unknown;
  try {
    parsed = JSON.parse(oracle.script);
  } catch {
    throw new ForbiddenError('Frozen oracle script is not valid JSON');
  }
  if (hashImpactCheck(parsed) !== oracle.scriptSha256) {
    throw new ForbiddenError('Frozen oracle script does not match its recorded SHA-256');
  }
  return impactCheckSpecSchema.parse(parsed);
}

/** Throws unless `spec` is byte-for-byte (canonically) the spec that was frozen. */
export function assertSpecMatchesFrozenOracle(oracle: FrozenImpactOracle, spec: unknown): ImpactCheckSpec {
  const frozen = frozenOracleSpec(oracle);
  if (hashImpactCheck(spec) !== oracle.scriptSha256) {
    throw new ForbiddenError(
      `Impact check differs from the frozen oracle for finding ${oracle.findingId}; refusing to score with a different check`,
    );
  }
  return frozen;
}

// ---------------------------------------------------------------------------
// Scenario execution in the sandbox
// ---------------------------------------------------------------------------

export interface ScenarioRuntime {
  /** The target's `runtime.startCommand`, run without a shell. */
  startCommand: string;
  /** Only the port and path are used; the host must be loopback. */
  healthUrl?: string;
  /** Target's own `.env.sandbox`. */
  envFilePath?: string;
}

export interface RunScenarioInput {
  requests: readonly VariantRequest[];
  /** Principal-recipe credential acquisition, replayed on this boot before the clean measurement. */
  setup?: readonly VariantRequest[];
  impactCheck: unknown;
  runtime: ScenarioRuntime;
  bootTimeoutMs?: number;
  requestTimeoutMs?: number;
}

export interface ScenarioResponse {
  index: number;
  /** Which parallel copy, for a request sent with `concurrency` > 1. */
  copy?: number;
  status: number | null;
  headers?: Record<string, string>;
  durationMs?: number;
  bodyPreview: string;
  error?: string;
}

/** One setup step's outcome: its status and the variable names it set (never their values). */
export interface SetupStepReport {
  status: number | null;
  extracted: string[];
}

export interface ScenarioResult {
  impactBefore: boolean;
  impactAfter: boolean;
  responses: ScenarioResponse[];
  healthAliveAfter?: boolean;
  setup?: SetupStepReport[];
}

const setupStepReportSchema = z.object({
  status: z.number().int().nullable(),
  extracted: z.array(z.string().max(64)).max(10),
});

const scenarioResponseSchema = z.object({
  index: z.number().int().nonnegative(),
  service: z.string().max(80).optional(),
  copy: z.number().int().nonnegative().optional(),
  status: z.number().int().nullable(),
  headers: z.record(z.string(), z.string()).optional(),
  durationMs: z.number().nonnegative().optional(),
  bodyPreview: z.string(),
  error: z.string().optional(),
});

const runnerOutputSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    impactBefore: z.boolean(),
    impactAfter: z.boolean(),
    responses: z.array(scenarioResponseSchema),
    healthAliveAfter: z.boolean().optional(),
    setup: z.array(setupStepReportSchema).max(MAX_SETUP_REQUESTS).optional(),
  }),
  z.object({ ok: z.literal(false), error: z.string(), detail: z.string().optional() }),
]);

const probeRunnerOutputSchema = z.discriminatedUnion('ok', [
  z.object({
    ok: z.literal(true),
    mode: z.literal('probe').optional(),
    responses: z.array(scenarioResponseSchema),
    healthAliveAfter: z.boolean().optional(),
    setup: z.array(setupStepReportSchema).max(MAX_SETUP_REQUESTS).optional(),
  }),
  z.object({ ok: z.literal(false), error: z.string(), detail: z.string().optional() }),
]);

export function resolveRuntimeTarget(runtime: ScenarioRuntime): { port: number; readyPath: string; command: string[] } {
  const command = runtime.startCommand.trim().split(/\s+/).filter((token) => token.length > 0);
  if (command.length === 0) throw new ValidationError('Scenario runtime has an empty startCommand');
  if (!runtime.healthUrl) return { port: 3000, readyPath: '/', command };

  let url: URL;
  try {
    url = new URL(runtime.healthUrl);
  } catch {
    throw new ValidationError('Scenario runtime healthUrl is invalid');
  }
  if (!LOOPBACK_HOSTS.has(url.hostname)) {
    throw new ValidationError(`healthUrl must point at the sandboxed app on loopback (got '${url.hostname}')`);
  }
  return {
    port: url.port ? Number(url.port) : 80,
    readyPath: `${url.pathname}${url.search}` || '/',
    command,
  };
}

function validateSetup(rawSetup: readonly VariantRequest[] | undefined): VariantRequest[] {
  if (!rawSetup || rawSetup.length === 0) return [];
  const parsed = z.array(variantRequestSchema).max(MAX_SETUP_REQUESTS).safeParse(rawSetup);
  if (!parsed.success) throw new ValidationError(`Setup request rejected: ${parsed.error.issues[0]?.message ?? 'invalid setup'}`);
  for (const req of parsed.data) {
    const problem = pathProblem(req.path);
    if (problem) throw new ValidationError(`Setup request rejected: ${problem}`);
    if ((req.concurrency ?? 1) > 1) throw new ValidationError('Setup requests are sent once; concurrency is not allowed');
  }
  return parsed.data;
}

function validateRequests(rawRequests: readonly VariantRequest[]): VariantRequest[] {
  const parsedList = z.array(variantRequestSchema).min(1).max(MAX_SCENARIO_REQUESTS).safeParse(rawRequests);
  if (!parsedList.success) {
    const issue = parsedList.error.issues[0];
    throw new ValidationError(`Scenario request rejected: ${issue ? issue.message : 'invalid requests'}`);
  }
  for (const req of parsedList.data) {
    const problem = pathProblem(req.path);
    if (problem) throw new ValidationError(`Scenario request rejected: ${problem}`);
  }
  return parsedList.data;
}

async function executeRunnerInSandbox<T extends { ok: true }>(
  sandbox: SandboxExecutor,
  worktreePath: string,
  runtime: ScenarioRuntime,
  configPayload: Record<string, unknown>,
  outputSchema: z.ZodType<T | { ok: false; error: string; detail?: string }>,
  options: { redactor?: SecretRedactor; joinNetworkOf?: string; internalNetwork?: string } = {},
): Promise<T> {
  const runId = randomUUID();
  const scratchDir = path.join(worktreePath, SCRATCH_DIR);
  const runnerFile = `scenarioRunner-${runId}.mjs`;
  const configFile = `scenario-${runId}.json`;
  mkdirSync(scratchDir, { recursive: true });
  copyFileSync(RUNNER_SOURCE_PATH, path.join(scratchDir, runnerFile));
  writeFileSync(path.join(scratchDir, configFile), JSON.stringify(configPayload), 'utf-8');

  try {
    const run = await sandbox.run({
      command: ['node', `${SCRATCH_DIR}/${runnerFile}`, `${SCRATCH_DIR}/${configFile}`],
      hostWorkdir: worktreePath,
      envFilePath: runtime.envFilePath,
      ...(options.joinNetworkOf ? { joinNetworkOf: options.joinNetworkOf } : {}),
      ...(options.internalNetwork ? { internalNetwork: options.internalNetwork } : {}),
    });
    if (run.timedOut) throw new ValidationError('Scenario runner timed out inside the sandbox');

    // The booted app shares the sandbox with the runner (and from B9 runs Blue's patched code),
    // so it could write a forged result line into the runner's stdout. The runner kills the
    // app's process group before printing and exits 0 right after, hence: exactly one marker,
    // a clean exit, and anything else fails closed.
    const markerLines = run.stdout.split(/\r?\n/).filter((line) => line.startsWith(RUNNER_MARKER));
    if (markerLines.length === 0) {
      throw new ValidationError(`Scenario runner produced no result (exit ${String(run.exitCode)})`);
    }
    if (markerLines.length > 1) {
      throw new ValidationError(
        `Scenario runner output contains ${markerLines.length} result lines; refusing a possibly forged verdict`,
      );
    }
    if (run.exitCode !== 0) {
      throw new ValidationError(`Scenario runner exited abnormally (exit ${String(run.exitCode)})`);
    }
    const markerLine = markerLines[0]!;
    let raw: unknown;
    try {
      raw = JSON.parse(markerLine.slice(RUNNER_MARKER.length));
    } catch {
      throw new ValidationError('Scenario runner produced malformed output');
    }
    const parsed = outputSchema.safeParse(raw);
    if (!parsed.success) throw new ValidationError('Scenario runner output failed validation');
    if (!parsed.data.ok) {
      const detail = options.redactor ? options.redactor.redact(parsed.data.detail ?? '') : (parsed.data.detail ?? '');
      throw new ValidationError(`Scenario failed: ${parsed.data.error}${detail ? ` — ${detail}` : ''}`);
    }
    return parsed.data;
  } finally {
    rmSync(path.join(scratchDir, runnerFile), { force: true });
    rmSync(path.join(scratchDir, configFile), { force: true });
    try {
      rmdirSync(scratchDir);
    } catch {
      // not empty or already gone
    }
  }
}

/**
 * Boots the target inside the sandbox, runs `requests`, and scores `impactCheck` before and
 * after. The runner is copied into the worktree's `.antflow/` for the run and removed after.
 */
export async function runScenario(
  sandbox: SandboxExecutor,
  worktreePath: string,
  input: RunScenarioInput,
  options: { redactor?: SecretRedactor } = {},
): Promise<ScenarioResult> {
  const review = reviewImpactCheck(input.impactCheck);
  if (!review.ok) throw new ValidationError(`Impact check rejected: ${review.reason}`);
  const requests = validateRequests(input.requests);
  const setup = validateSetup(input.setup);
  if (!scenarioFitsImpactCheck(review.spec, { requests })) {
    // Fail closed: callers treat a ValidationError as "exploited", never as "held".
    throw new ValidationError('Scenario does not send the request (or parallel copies) the impact check reads responses from');
  }
  const target = resolveRuntimeTarget(input.runtime);

  const parsed = await executeRunnerInSandbox(
    sandbox,
    worktreePath,
    input.runtime,
    {
      mode: 'oracle',
      startCommand: target.command,
      port: target.port,
      readyPath: target.readyPath,
      bootTimeoutMs: input.bootTimeoutMs ?? 15_000,
      requestTimeoutMs: input.requestTimeoutMs ?? 3_000,
      requests,
      ...(setup.length > 0 ? { setup } : {}),
      impactCheck: review.spec,
    },
    runnerOutputSchema,
    options,
  );

  const result: ScenarioResult = {
    impactBefore: parsed.impactBefore,
    impactAfter: parsed.impactAfter,
    responses: parsed.responses,
    ...(parsed.healthAliveAfter !== undefined ? { healthAliveAfter: parsed.healthAliveAfter } : {}),
    ...(parsed.setup ? { setup: parsed.setup } : {}),
  };
  // Response bodies can echo secrets from the target's env; this is the LLM-facing edge.
  return options.redactor ? options.redactor.redactObject(result) : result;
}

export interface EvaluateWithFrozenOracleInput {
  oracle: FrozenImpactOracle;
  /** The check the caller wants to score with; must canonically equal the frozen one. */
  spec: unknown;
  requests: readonly VariantRequest[];
  setup?: readonly VariantRequest[];
  runtime: ScenarioRuntime;
  sandbox: SandboxExecutor;
  worktreePath: string;
  redactor?: SecretRedactor;
}

export interface ProbeSandboxHttpInput {
  requests: readonly VariantRequest[];
  setup?: readonly VariantRequest[];
  runtime: ScenarioRuntime;
  bootTimeoutMs?: number;
  requestTimeoutMs?: number;
}

export interface ProbeSandboxHttpResult {
  ok: true;
  responses: ScenarioResponse[];
  healthAliveAfter: boolean;
  setup?: SetupStepReport[];
}

/**
 * Interactive HTTP probe inside the sandbox in `probe` mode: skips `evaluateImpactCheck`,
 * enforces loopback `healthUrl` and safe paths, and redacts response payloads/headers.
 */
export async function probeSandboxHttp(
  sandbox: SandboxExecutor,
  worktreePath: string,
  input: ProbeSandboxHttpInput,
  options: { redactor?: SecretRedactor } = {},
): Promise<ProbeSandboxHttpResult> {
  const requests = validateRequests(input.requests);
  const setup = validateSetup(input.setup);
  const target = resolveRuntimeTarget(input.runtime);

  const parsed = await executeRunnerInSandbox(
    sandbox,
    worktreePath,
    input.runtime,
    {
      mode: 'probe',
      startCommand: target.command,
      port: target.port,
      readyPath: target.readyPath,
      bootTimeoutMs: input.bootTimeoutMs ?? 15_000,
      requestTimeoutMs: input.requestTimeoutMs ?? 3_000,
      requests,
      ...(setup.length > 0 ? { setup } : {}),
    },
    probeRunnerOutputSchema,
    options,
  );

  const result: ProbeSandboxHttpResult = {
    ok: true,
    responses: parsed.responses,
    healthAliveAfter: parsed.healthAliveAfter ?? false,
    ...(parsed.setup ? { setup: parsed.setup } : {}),
  };
  return options.redactor ? options.redactor.redactObject(result) : result;
}

export interface ProbeRunningServiceInput {
  /** The exploration instance's container (design §3.2), already running the target. */
  serviceContainerId?: string;
  /**
   * Design §14.4: a member of a running system instance. The runner joins the system's
   * harness-created `--internal` network and calls the member by its alias. Exactly one of
   * `serviceContainerId` / `systemMember` is required.
   */
  systemMember?: {
    internalNetwork: string;
    host: string;
    /** Every member's alias → port; lets a request name another member via `service` (§14.6). */
    members?: Readonly<Record<string, number>>;
  };
  requests: readonly VariantRequest[];
  setup?: readonly VariantRequest[];
  runtime: ScenarioRuntime;
  /** How long to wait for the app to answer its health path (first probe after boot). */
  bootTimeoutMs?: number;
  requestTimeoutMs?: number;
  /** Parent dir for the runner's scratch dir; must be mountable by Docker (OS temp dir by default). */
  scratchRoot?: string;
}

/**
 * Design §3.2 exploration probing: runs the same probe runner, but in a separate one-shot sandbox
 * that shares the long-lived exploration instance's loopback-only network, so state persists
 * across probes. The runner gets an empty scratch directory and no target env — it only talks HTTP.
 * Probe output is exploration evidence only; nothing confirms on this instance.
 */
export async function probeRunningService(
  sandbox: SandboxExecutor,
  input: ProbeRunningServiceInput,
  options: { redactor?: SecretRedactor } = {},
): Promise<ProbeSandboxHttpResult> {
  if ((input.serviceContainerId === undefined) === (input.systemMember === undefined)) {
    throw new ValidationError('A probe attaches to exactly one service container or system member');
  }
  const requests = validateRequests(input.requests);
  const setup = validateSetup(input.setup);
  const target = resolveRuntimeTarget(input.runtime);
  if (input.scratchRoot) mkdirSync(input.scratchRoot, { recursive: true });
  const scratchRoot = mkdtempSync(path.join(input.scratchRoot ?? os.tmpdir(), 'antflow-probe-'));
  // mkdtemp is 0700; the sandbox runs as nobody and must be able to read the runner.
  chmodSync(scratchRoot, 0o755);
  try {
    const parsed = await executeRunnerInSandbox(
      sandbox,
      scratchRoot,
      { startCommand: input.runtime.startCommand },
      {
        mode: 'probe',
        attach: true,
        port: target.port,
        readyPath: target.readyPath,
        bootTimeoutMs: input.bootTimeoutMs ?? 5_000,
        requestTimeoutMs: input.requestTimeoutMs ?? 3_000,
        requests,
        ...(setup.length > 0 ? { setup } : {}),
        ...(input.systemMember ? { host: input.systemMember.host } : {}),
        ...(input.systemMember?.members ? { members: input.systemMember.members } : {}),
      },
      probeRunnerOutputSchema,
      input.systemMember
        ? { ...options, internalNetwork: input.systemMember.internalNetwork }
        : { ...options, joinNetworkOf: input.serviceContainerId },
    );
    const result: ProbeSandboxHttpResult = {
      ok: true,
      responses: parsed.responses,
      healthAliveAfter: parsed.healthAliveAfter ?? false,
      ...(parsed.setup ? { setup: parsed.setup } : {}),
    };
    return options.redactor ? options.redactor.redactObject(result) : result;
  } finally {
    rmSync(scratchRoot, { recursive: true, force: true });
  }
}

/** Scores a scenario with the frozen check only; any other check is refused before running. */
export async function evaluateWithFrozenOracle(
  input: EvaluateWithFrozenOracleInput,
): Promise<ScenarioResult & { exploited: boolean }> {
  const frozenSpec = assertSpecMatchesFrozenOracle(input.oracle, input.spec);
  const result = await runScenario(
    input.sandbox,
    input.worktreePath,
    {
      requests: input.requests,
      ...(input.setup ? { setup: input.setup } : {}),
      impactCheck: frozenSpec,
      runtime: input.runtime,
    },
    { redactor: input.redactor },
  );
  return { ...result, exploited: result.impactAfter };
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

/** Stores the frozen oracle as an incident artifact and emits IMPACT_ORACLE_FROZEN. */
export async function recordFrozenOracle(
  incidents: IncidentService,
  ctx: RequestContext,
  incidentId: string,
  oracle: FrozenImpactOracle,
): Promise<void> {
  await incidents.patchDetail(ctx, incidentId, { oracle });
  await incidents.emitEvent(ctx, incidentId, 'IMPACT_ORACLE_FROZEN', {
    findingId: oracle.findingId,
    scriptSha256: oracle.scriptSha256,
    frozenAt: oracle.frozenAt,
  });
}
