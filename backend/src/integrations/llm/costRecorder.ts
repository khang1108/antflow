import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { NotFoundError } from '../../core/errors';
import type { Clock } from '../../core/security/ports';
import type { DatabaseClient } from '../../db/client';
import { costRecords, securityIncidents } from '../../db/schema';
import type { RequestContext } from '../../core/context';
import type { IncidentService } from '../../workflow/incident/incidents.service';
import { costRecordSchema, type CostRecord } from '../../contracts/incident';
import { createSecretRedactor } from '../../engine/guardrails/secretRedactor';
import type { SandboxExecutor, SandboxRunOptions, SandboxRunResult } from '../../engine/sandbox/dockerSandbox';
import { resolveModelTokenPrice } from './modelRegistry';

/**
 * Deterministic USD estimate (6 decimals) from the modelRegistry price table, or null when the model
 * is not priced there. Callers record unpriced usage as 0 USD and flag it; they never borrow
 * another model's rate.
 */
export function estimateLlmCostUsd(modelId: string, inputTokens: number, outputTokens: number): number | null {
  const price = resolveModelTokenPrice(modelId);
  if (!price) return null;
  const safeIn = Math.max(0, Number.isFinite(inputTokens) ? inputTokens : 0);
  const safeOut = Math.max(0, Number.isFinite(outputTokens) ? outputTokens : 0);
  const raw = (safeIn * price.inputUsdPerMillion + safeOut * price.outputUsdPerMillion) / 1_000_000;
  return Math.round(raw * 1_000_000) / 1_000_000;
}

export interface CostTotals {
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
  sandboxRuns: number;
  sandboxMs: number;
}

export interface RoleCostBreakdown extends CostTotals {
  role: string;
}

export interface IncidentCostSummary {
  incidentId: string;
  totals: CostTotals;
  byRole: RoleCostBreakdown[];
  records: CostRecord[];
  /** Models whose usage is recorded with 0 USD because modelRegistry has no price for them. */
  unpricedModelIds: string[];
}

export interface RecordLlmUsageInput {
  incidentId: string;
  role: string;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
}

export interface RecordSandboxRunInput {
  incidentId: string;
  role: string;
  durationMs: number;
  runs?: number;
}

export interface EmitThinkingInput {
  incidentId: string;
  phase: 'started' | 'finished';
  role: string;
  workerId?: string;
  modelId?: string;
  round?: number;
  findingId?: string;
  findingKey?: string;
  inputTokens?: number;
  outputTokens?: number;
}

export interface CostRecorder {
  recordLlmUsage(ctx: RequestContext, input: RecordLlmUsageInput): Promise<CostRecord>;
  recordSandboxRun(ctx: RequestContext, input: RecordSandboxRunInput): Promise<CostRecord>;
  emitThinking(ctx: RequestContext, input: EmitThinkingInput): Promise<void>;
  getIncidentCost(ctx: RequestContext, incidentId: string): Promise<IncidentCostSummary>;
}

export interface CostRecorderDeps {
  dbClient: DatabaseClient;
  incidents: Pick<IncidentService, 'emitEvent'>;
  clock: Clock;
}

/** Sandbox rows and zero-token rows need no price; LLM rows need a modelRegistry price. */
function isPriced(record: CostRecord): boolean {
  if (record.modelId === SANDBOX_MODEL_ID) return true;
  if (record.inputTokens === 0 && record.outputTokens === 0) return true;
  return resolveModelTokenPrice(record.modelId) !== null;
}

const SANDBOX_MODEL_ID = 'sandbox';

function normalizeCount(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value);
}

export function createCostRecorder(deps: CostRecorderDeps): CostRecorder {
  async function assertOrgIncident(orgId: string, incidentId: string): Promise<void> {
    const row = await deps.dbClient.db
      .select({ id: securityIncidents.id })
      .from(securityIncidents)
      .where(and(eq(securityIncidents.orgId, orgId), eq(securityIncidents.id, incidentId)))
      .get();
    if (!row) {
      throw new NotFoundError(`Incident ${incidentId} not found in organization`);
    }
  }

  async function persistAndEmit(ctx: RequestContext, record: CostRecord): Promise<CostRecord> {
    await deps.dbClient.db.insert(costRecords).values({
      id: `cost_${randomUUID()}`,
      orgId: ctx.orgId,
      incidentId: record.incidentId,
      role: record.role,
      modelId: record.modelId,
      inputTokens: record.inputTokens,
      outputTokens: record.outputTokens,
      estimatedUsd: record.estimatedUsd,
      sandboxRuns: record.sandboxRuns,
      sandboxMs: record.sandboxMs,
      recordedAt: record.recordedAt,
    });
    await deps.incidents.emitEvent(ctx, record.incidentId, 'COST_RECORDED', {
      role: record.role,
      modelId: record.modelId,
      inputTokens: record.inputTokens,
      outputTokens: record.outputTokens,
      estimatedUsd: record.estimatedUsd,
      priced: isPriced(record),
      sandboxRuns: record.sandboxRuns,
      sandboxMs: record.sandboxMs,
      recordedAt: record.recordedAt,
    });
    return record;
  }

  return {
    async recordLlmUsage(ctx, input) {
      await assertOrgIncident(ctx.orgId, input.incidentId);
      const inputTokens = normalizeCount(input.inputTokens);
      const outputTokens = normalizeCount(input.outputTokens);
      const estimatedUsd = estimateLlmCostUsd(input.modelId, inputTokens, outputTokens);
      const record = costRecordSchema.parse({
        incidentId: input.incidentId,
        role: input.role,
        modelId: input.modelId,
        inputTokens,
        outputTokens,
        estimatedUsd: estimatedUsd ?? 0,
        sandboxRuns: 0,
        sandboxMs: 0,
        recordedAt: deps.clock.now().toISOString(),
      });
      return persistAndEmit(ctx, record);
    },

    async recordSandboxRun(ctx, input) {
      await assertOrgIncident(ctx.orgId, input.incidentId);
      const record = costRecordSchema.parse({
        incidentId: input.incidentId,
        role: input.role,
        modelId: SANDBOX_MODEL_ID,
        inputTokens: 0,
        outputTokens: 0,
        estimatedUsd: 0,
        sandboxRuns: Math.max(1, normalizeCount(input.runs ?? 1)),
        sandboxMs: normalizeCount(input.durationMs),
        recordedAt: deps.clock.now().toISOString(),
      });
      return persistAndEmit(ctx, record);
    },

    async emitThinking(ctx, input) {
      const eventType = input.phase === 'started' ? 'AGENT_THINKING_STARTED' : 'AGENT_THINKING_FINISHED';
      await deps.incidents.emitEvent(ctx, input.incidentId, eventType, {
        role: input.role,
        ...(input.workerId ? { workerId: input.workerId } : {}),
        ...(input.modelId ? { modelId: input.modelId } : {}),
        ...(input.round !== undefined ? { round: input.round } : {}),
        ...(input.findingId ? { findingId: input.findingId } : {}),
        ...(input.findingKey ? { findingKey: input.findingKey } : {}),
        ...(input.inputTokens !== undefined ? { inputTokens: normalizeCount(input.inputTokens) } : {}),
        ...(input.outputTokens !== undefined ? { outputTokens: normalizeCount(input.outputTokens) } : {}),
      });
    },

    async getIncidentCost(ctx, incidentId) {
      await assertOrgIncident(ctx.orgId, incidentId);
      const rows = await deps.dbClient.db
        .select()
        .from(costRecords)
        .where(and(eq(costRecords.orgId, ctx.orgId), eq(costRecords.incidentId, incidentId)))
        .orderBy(asc(costRecords.recordedAt), asc(costRecords.id))
        .all();

      const records: CostRecord[] = [];
      const totals: CostTotals = {
        inputTokens: 0,
        outputTokens: 0,
        estimatedUsd: 0,
        sandboxRuns: 0,
        sandboxMs: 0,
      };
      const byRoleMap = new Map<string, RoleCostBreakdown>();
      const unpriced = new Set<string>();

      for (const row of rows) {
        const parsed = costRecordSchema.parse({
          incidentId: row.incidentId,
          role: row.role,
          modelId: row.modelId,
          inputTokens: row.inputTokens,
          outputTokens: row.outputTokens,
          estimatedUsd: row.estimatedUsd,
          sandboxRuns: row.sandboxRuns,
          sandboxMs: row.sandboxMs,
          recordedAt: row.recordedAt,
        });
        records.push(parsed);
        if (!isPriced(parsed)) unpriced.add(parsed.modelId);
        totals.inputTokens += parsed.inputTokens;
        totals.outputTokens += parsed.outputTokens;
        totals.estimatedUsd = Math.round((totals.estimatedUsd + parsed.estimatedUsd) * 1_000_000) / 1_000_000;
        totals.sandboxRuns += parsed.sandboxRuns;
        totals.sandboxMs += parsed.sandboxMs;

        const bucket = byRoleMap.get(parsed.role) ?? {
          role: parsed.role,
          inputTokens: 0,
          outputTokens: 0,
          estimatedUsd: 0,
          sandboxRuns: 0,
          sandboxMs: 0,
        };
        bucket.inputTokens += parsed.inputTokens;
        bucket.outputTokens += parsed.outputTokens;
        bucket.estimatedUsd = Math.round((bucket.estimatedUsd + parsed.estimatedUsd) * 1_000_000) / 1_000_000;
        bucket.sandboxRuns += parsed.sandboxRuns;
        bucket.sandboxMs += parsed.sandboxMs;
        byRoleMap.set(parsed.role, bucket);
      }

      return {
        incidentId,
        totals,
        byRole: [...byRoleMap.values()],
        records,
        unpricedModelIds: [...unpriced],
      };
    },
  };
}

/** The write side of cost telemetry that pipeline steps use (wrap with bestEffortCostTelemetry). */
export interface CostTelemetry {
  recordLlmUsage(ctx: RequestContext, input: RecordLlmUsageInput): Promise<unknown>;
  recordSandboxRun(ctx: RequestContext, input: RecordSandboxRunInput): Promise<unknown>;
  emitThinking(ctx: RequestContext, input: EmitThinkingInput): Promise<unknown>;
}

const telemetryRedactor = createSecretRedactor([]);

function logTelemetryFailure(operation: string, error: unknown): void {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : 'unknown error';
  console.warn(`[cost-telemetry] ${operation} failed (ignored): ${telemetryRedactor.redact(message).slice(0, 300)}`);
}

/**
 * Cost recording is best-effort telemetry: a failure is logged (redacted) and swallowed so it can
 * never replace a sandbox result, abort a Blue/Red turn, or turn valid LLM output into a fallback.
 */
export function bestEffortCostTelemetry(recorder: CostTelemetry | undefined): BestEffortCostTelemetry | undefined {
  if (!recorder) return undefined;
  if (recorder instanceof BestEffortCostTelemetry) return recorder;
  return new BestEffortCostTelemetry(recorder);
}

export class BestEffortCostTelemetry {
  constructor(private readonly inner: CostTelemetry) {}

  async recordLlmUsage(ctx: RequestContext, input: RecordLlmUsageInput): Promise<void> {
    try {
      await this.inner.recordLlmUsage(ctx, input);
    } catch (error) {
      logTelemetryFailure('recordLlmUsage', error);
    }
  }

  async recordSandboxRun(ctx: RequestContext, input: RecordSandboxRunInput): Promise<void> {
    try {
      await this.inner.recordSandboxRun(ctx, input);
    } catch (error) {
      logTelemetryFailure('recordSandboxRun', error);
    }
  }

  async emitThinking(ctx: RequestContext, input: EmitThinkingInput): Promise<void> {
    try {
      await this.inner.emitThinking(ctx, input);
    } catch (error) {
      logTelemetryFailure('emitThinking', error);
    }
  }
}

/**
 * Invokes an optional telemetry callback (usage / thinking hooks) without ever letting it throw
 * into the caller's control flow.
 */
export async function invokeTelemetryHook(name: string, hook: () => unknown): Promise<void> {
  try {
    await hook();
  } catch (error) {
    logTelemetryFailure(name, error);
  }
}

/**
 * Wraps a SandboxExecutor to record every run into `cost_records` under `role` (best-effort: the
 * sandbox result or error is always what the caller gets).
 */
export function wrapSandboxWithCostRecorder(
  sandbox: SandboxExecutor,
  costRecorder: CostTelemetry | undefined,
  ctx: RequestContext,
  incidentId: string,
  role: string,
): SandboxExecutor {
  const telemetry = bestEffortCostTelemetry(costRecorder);
  if (!telemetry) return sandbox;
  return {
    checkHealth: () => sandbox.checkHealth(),
    async run(options: SandboxRunOptions): Promise<SandboxRunResult> {
      const started = Date.now();
      let measuredMs = 0;
      try {
        const result = await sandbox.run(options);
        measuredMs = result.durationMs;
        return result;
      } catch (error) {
        measuredMs = Math.max(0, Date.now() - started);
        throw error;
      } finally {
        await telemetry.recordSandboxRun(ctx, { incidentId, role, durationMs: measuredMs });
      }
    },
  };
}
