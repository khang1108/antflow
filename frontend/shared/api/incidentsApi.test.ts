import { afterEach, describe, expect, it, vi } from 'vitest';
import { httpClient } from '../bridge/authClient';
import { trustReportSchema } from '@contracts/index';
import { incidentsApi } from './incidentsApi';

describe('U1 — incidentsApi Trust Report, Cost & Bad Patch Bench', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('trust report contract', () => {
    const baseReport = {
      incidentId: 'inc_1',
      findingId: 'fin_1',
      diffSha256: 'a'.repeat(64),
      verdict: 'verified',
      gates: (['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G7'] as const).map((id) => ({
        id,
        passed: true,
        detail: `${id} ok`,
      })),
      createdAt: '2026-11-23T08:00:00.000Z',
    };

    it('parses a full report', () => {
      const parsed = trustReportSchema.parse({
        ...baseReport,
        changeClass: 'stateless',
        changeClassReasons: ['Exact npm version bump'],
        autonomyLevel: 2,
        autonomyReason: 'Stateless verified patch',
        warnings: [],
      });
      expect(parsed.gates).toHaveLength(7);
      expect(parsed.autonomyLevel).toBe(2);
    });

    it('parses a report with nullable changeClass/autonomyLevel omitted', () => {
      const parsed = trustReportSchema.parse(baseReport);
      expect(parsed.changeClass).toBeNull();
      expect(parsed.autonomyLevel).toBeNull();
      expect(parsed.autonomyReason).toBeNull();
      expect(parsed.changeClassReasons).toEqual([]);
      expect(parsed.warnings).toEqual([]);
    });

    it('rejects malformed reports', () => {
      expect(() => trustReportSchema.parse({ ...baseReport, diffSha256: 'short' })).toThrow();
      expect(() =>
        trustReportSchema.parse({ ...baseReport, gates: [{ id: 'G9', passed: true, detail: 'x' }] }),
      ).toThrow();
      expect(() => trustReportSchema.parse({ ...baseReport, verdict: 'maybe' })).toThrow();
      expect(() => trustReportSchema.parse({ ...baseReport, autonomyLevel: 1 })).toThrow();
    });
  });

  it('validates getCost responses with totals, byRole, and records', async () => {
    const spy = vi.spyOn(httpClient, 'get').mockResolvedValue({
      incidentId: 'inc_1',
      totals: {
        inputTokens: 1500,
        outputTokens: 300,
        estimatedUsd: 0.009,
        sandboxRuns: 2,
        sandboxMs: 650,
      },
      byRole: [
        {
          role: 'patch-engineer',
          inputTokens: 1500,
          outputTokens: 300,
          estimatedUsd: 0.009,
          sandboxRuns: 0,
          sandboxMs: 0,
        },
      ],
      records: [
        {
          incidentId: 'inc_1',
          role: 'patch-engineer',
          modelId: 'anthropic.claude-sonnet-4-v1',
          inputTokens: 1500,
          outputTokens: 300,
          estimatedUsd: 0.009,
          sandboxRuns: 0,
          sandboxMs: 0,
          recordedAt: '2026-11-23T08:00:00.000Z',
        },
      ],
    });

    const result = await incidentsApi.getCost('inc_1');
    expect(spy).toHaveBeenCalledWith('/security/incidents/inc_1/cost');
    expect(result.totals.estimatedUsd).toBe(0.009);
    expect(result.byRole[0]?.role).toBe('patch-engineer');
  });

  it('validates latestBench and runBench calls', async () => {
    const getSpy = vi.spyOn(httpClient, 'get').mockResolvedValue({
      run: null,
      unexpectedCatchPatchIds: [],
      running: [{ runId: 'bench_1', targetId: 'minibank-mobile' }],
      lastFailure: null,
    });
    const postSpy = vi.spyOn(httpClient, 'post').mockResolvedValue({
      runId: 'bench_1',
      targetId: 'minibank-mobile',
      status: 'queued',
    });

    const started = await incidentsApi.runBench('minibank-mobile');
    expect(postSpy).toHaveBeenCalledWith('/security/bench/bad-patches/run', {
      targetId: 'minibank-mobile',
    });
    expect(started.status).toBe('queued');

    const latest = await incidentsApi.latestBench('minibank-mobile');
    expect(getSpy).toHaveBeenCalledWith('/security/bench/bad-patches/latest?targetId=minibank-mobile');
    expect(latest.running).toHaveLength(1);
  });

  it('parses latestBench with unexpectedCatchPatchIds and a completed run', async () => {
    const summary = {
      badCaught: 3,
      badTotal: 4,
      caughtByGate: { G1: 2, G4: 1 },
      missedPatchIds: ['bad-4'],
      goodTotal: 2,
      falseRejects: 0,
      falseRejectPatchIds: [],
    };
    vi.spyOn(httpClient, 'get').mockResolvedValue({
      run: {
        id: 'bench_1',
        targetId: 'minibank-mobile',
        gate: summary,
        baseline: { ...summary, badCaught: 1 },
        results: [],
        startedAt: '2026-11-23T08:00:00.000Z',
        completedAt: '2026-11-23T08:05:00.000Z',
      },
      unexpectedCatchPatchIds: ['bad-2'],
      running: [],
      lastFailure: null,
    });
    const latest = await incidentsApi.latestBench('minibank-mobile');
    expect(latest.unexpectedCatchPatchIds).toEqual(['bad-2']);
    expect(latest.run?.gate.badCaught).toBe(3);
  });

  it('rejects malformed latestBench and cost responses', async () => {
    vi.spyOn(httpClient, 'get').mockResolvedValue({ run: null });
    await expect(incidentsApi.latestBench('minibank-mobile')).rejects.toThrow();
    vi.spyOn(httpClient, 'get').mockResolvedValue({ incidentId: 'inc_1', totals: {}, byRole: [], records: [] });
    await expect(incidentsApi.getCost('inc_1')).rejects.toThrow();
  });
});
