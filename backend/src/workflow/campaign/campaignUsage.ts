import type { RequestContext } from '../../core/context';
import type { SandboxExecutor, SandboxRunOptions, SandboxRunResult, SandboxServiceHandle, SandboxServiceOptions } from '../../engine/sandbox/dockerSandbox';
import { bestEffortCostTelemetry, estimateLlmCostUsd, type CostTelemetry } from '../../integrations/llm/costRecorder';

interface LlmEntry {
  role: string;
  modelId: string;
  inputTokens: number;
  outputTokens: number;
}

interface SandboxEntry {
  role: string;
  runs: number;
  durationMs: number;
}

export interface CampaignUsageTotals {
  inputTokens: number;
  outputTokens: number;
  /** Null when any token-bearing model has no modelRegistry price (never borrowed from another model). */
  estimatedUsd: number | null;
  /** The model that consumed the most tokens, or null when no LLM ran. */
  dominantModelId: string | null;
  sandboxRuns: number;
  sandboxMs: number;
}

/**
 * Tokens and sandbox time spent by one campaign, kept in memory because an audit campaign runs
 * before any incident exists. Billed once at the end: to the incident that owns the campaign
 * (Flow A/C), or split evenly across the incidents an audit opens (design §11 "cost per confirmed
 * finding"); the audit run itself records the totals.
 */
export class CampaignUsageLedger {
  private readonly llm = new Map<string, LlmEntry>();
  private readonly sandbox = new Map<string, SandboxEntry>();

  addLlm(role: string, modelId: string, inputTokens: number, outputTokens: number): void {
    const inTok = Math.max(0, Math.round(Number.isFinite(inputTokens) ? inputTokens : 0));
    const outTok = Math.max(0, Math.round(Number.isFinite(outputTokens) ? outputTokens : 0));
    if (inTok === 0 && outTok === 0) return;
    const key = `${role}\u0000${modelId}`;
    const entry = this.llm.get(key) ?? { role, modelId, inputTokens: 0, outputTokens: 0 };
    entry.inputTokens += inTok;
    entry.outputTokens += outTok;
    this.llm.set(key, entry);
  }

  addSandboxRun(role: string, durationMs: number): void {
    const entry = this.sandbox.get(role) ?? { role, runs: 0, durationMs: 0 };
    entry.runs += 1;
    entry.durationMs += Math.max(0, Math.round(Number.isFinite(durationMs) ? durationMs : 0));
    this.sandbox.set(role, entry);
  }

  /** Records every sandbox run under `role`; the sandbox result or error is always what the caller gets. */
  wrapSandbox(sandbox: SandboxExecutor, role: string): SandboxExecutor {
    const startService = sandbox.startService?.bind(sandbox);
    return {
      // A service's whole lifetime is billed as one sandbox run when it stops.
      ...(startService
        ? {
            startService: async (options: SandboxServiceOptions): Promise<SandboxServiceHandle> => {
              const started = Date.now();
              const handle = await startService(options);
              let billed = false;
              return {
                containerId: handle.containerId,
                ...(handle.logsTail ? { logsTail: handle.logsTail.bind(handle) } : {}),
                ...(handle.logsSince ? { logsSince: handle.logsSince.bind(handle) } : {}),
                stop: async () => {
                  await handle.stop();
                  if (billed) return;
                  billed = true;
                  this.addSandboxRun(role, Date.now() - started);
                },
              };
            },
          }
        : {}),
      ...(sandbox.createSystemNetwork ? { createSystemNetwork: sandbox.createSystemNetwork.bind(sandbox) } : {}),
      checkHealth: () => sandbox.checkHealth(),
      run: async (options: SandboxRunOptions): Promise<SandboxRunResult> => {
        const started = Date.now();
        let measuredMs = 0;
        try {
          const result = await sandbox.run(options);
          measuredMs = result.durationMs;
          return result;
        } catch (error) {
          measuredMs = Date.now() - started;
          throw error;
        } finally {
          this.addSandboxRun(role, measuredMs);
        }
      },
    };
  }

  totals(): CampaignUsageTotals {
    let inputTokens = 0;
    let outputTokens = 0;
    let usd = 0;
    let priced = true;
    const byModel = new Map<string, number>();
    for (const entry of this.llm.values()) {
      inputTokens += entry.inputTokens;
      outputTokens += entry.outputTokens;
      const cost = estimateLlmCostUsd(entry.modelId, entry.inputTokens, entry.outputTokens);
      if (cost === null) priced = false;
      else usd += cost;
      byModel.set(entry.modelId, (byModel.get(entry.modelId) ?? 0) + entry.inputTokens + entry.outputTokens);
    }
    const dominantModelId = [...byModel.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
    let sandboxRuns = 0;
    let sandboxMs = 0;
    for (const entry of this.sandbox.values()) {
      sandboxRuns += entry.runs;
      sandboxMs += entry.durationMs;
    }
    return {
      inputTokens,
      outputTokens,
      estimatedUsd: priced ? Math.round(usd * 1_000_000) / 1_000_000 : null,
      dominantModelId,
      sandboxRuns,
      sandboxMs,
    };
  }

  /**
   * Writes the ledger into `cost_records`, split evenly across `incidentIds` (remainders go to the
   * first incident so the per-incident sums add up to the totals exactly). Best-effort telemetry.
   */
  async billTo(costRecorder: CostTelemetry | undefined, ctx: RequestContext, incidentIds: readonly string[]): Promise<void> {
    const telemetry = bestEffortCostTelemetry(costRecorder);
    if (!telemetry || incidentIds.length === 0) return;
    const n = incidentIds.length;
    const share = (total: number, index: number) => Math.floor(total / n) + (index === 0 ? total % n : 0);
    for (const [index, incidentId] of incidentIds.entries()) {
      for (const entry of this.llm.values()) {
        const inputTokens = share(entry.inputTokens, index);
        const outputTokens = share(entry.outputTokens, index);
        if (inputTokens === 0 && outputTokens === 0) continue;
        await telemetry.recordLlmUsage(ctx, { incidentId, role: entry.role, modelId: entry.modelId, inputTokens, outputTokens });
      }
      for (const entry of this.sandbox.values()) {
        const runs = share(entry.runs, index);
        if (runs === 0) continue;
        await telemetry.recordSandboxRun(ctx, { incidentId, role: entry.role, durationMs: share(entry.durationMs, index), runs });
      }
    }
  }
}
