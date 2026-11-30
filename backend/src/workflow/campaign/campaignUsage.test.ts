import { describe, expect, it } from 'vitest';
import type { RequestContext } from '../../core/context';
import type { CostTelemetry, RecordLlmUsageInput, RecordSandboxRunInput } from '../../integrations/llm/costRecorder';
import { CampaignUsageLedger } from './campaignUsage';

/** Audit campaigns run before any incident exists; their cost must still land somewhere, exactly once. */
describe('CampaignUsageLedger', () => {
  it('splits a campaign across the incidents it opened without losing or double-counting usage', async () => {
    const ledger = new CampaignUsageLedger();
    ledger.addLlm('red-lead', 'unpriced-test-model', 1001, 333);
    ledger.addLlm('authz-prober', 'unpriced-test-model', 500, 100);
    ledger.addSandboxRun('arbiter', 1000);
    ledger.addSandboxRun('arbiter', 2001);
    ledger.addSandboxRun('red-team-verifier', 7);

    const totals = ledger.totals();
    expect(totals).toMatchObject({ inputTokens: 1501, outputTokens: 433, sandboxRuns: 3, sandboxMs: 3008 });
    expect(totals.estimatedUsd).toBeNull(); // unpriced models are flagged, never borrowed a price
    expect(totals.dominantModelId).toBe('unpriced-test-model');

    const llm: RecordLlmUsageInput[] = [];
    const sandbox: RecordSandboxRunInput[] = [];
    const telemetry: CostTelemetry = {
      recordLlmUsage: async (_ctx, input) => llm.push(input),
      recordSandboxRun: async (_ctx, input) => sandbox.push(input),
      emitThinking: async () => undefined,
    };
    const ctx = { orgId: 'org', actorId: 'actor', correlationId: 'c' } as RequestContext;
    await ledger.billTo(telemetry, ctx, ['inc-1', 'inc-2', 'inc-3']);

    const sum = <T>(rows: T[], pick: (row: T) => number) => rows.reduce((acc, row) => acc + pick(row), 0);
    expect(sum(llm, (r) => r.inputTokens)).toBe(1501);
    expect(sum(llm, (r) => r.outputTokens)).toBe(433);
    expect(sum(sandbox, (r) => r.runs ?? 1)).toBe(3);
    expect(new Set(llm.map((r) => r.incidentId))).toEqual(new Set(['inc-1', 'inc-2', 'inc-3']));
  });
});
