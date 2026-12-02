import { afterEach, describe, expect, it, vi } from 'vitest';
import { httpClient } from '../auth/authClient';
import { finalVerificationSchema, trustReportSchema } from '@contracts/index';
import { incidentsApi } from './incidentsApi';

describe('U1 — incidentsApi Trust Report & Cost', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('trust report contract', () => {
    const baseReport = {
      incidentId: 'inc_1',
      findingId: 'fin_1',
      diffSha256: 'a'.repeat(64),
      verdict: 'verified',
      gates: (['tests', 'judge_fixed', 'integrity'] as const).map((id) => ({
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
      expect(parsed.gates).toHaveLength(3);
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
        trustReportSchema.parse({ ...baseReport, gates: [{ id: '', passed: true, detail: 'x' }] }),
      ).toThrow();
      expect(() => trustReportSchema.parse({ ...baseReport, verdict: 'maybe' })).toThrow();
      expect(() => trustReportSchema.parse({ ...baseReport, autonomyLevel: 1 })).toThrow();
    });
  });

  it('preserves an explicit campaign/candidate origin and does not infer it for legacy incidents', async () => {
    const incident = {
      id: 'inc_1', orgId: 'org-1', source: 'audit', targetId: 'target-1', advisoryId: null,
      assignmentId: 'assignment-1', sessionId: 'session-1', accountableHumanId: 'human-1',
      status: 'awaiting_approval', severity: 'HIGH', title: 'Confirmed issue',
      updatedAt: '2026-11-30T10:00:00.000Z', closedAt: null,
      detail: { campaignCandidate: { campaignId: 'campaign-1', candidateId: 'candidate-1' }, secret: 'not-for-renderer' },
    };
    const spy = vi.spyOn(httpClient, 'get').mockResolvedValue({ incident });
    const detail = await incidentsApi.get('inc_1');
    expect(detail.campaignCandidate).toEqual({ campaignId: 'campaign-1', candidateId: 'candidate-1' });
    expect(JSON.stringify(detail)).not.toContain('not-for-renderer');
    spy.mockResolvedValue({ incident: { ...incident, detail: {} } });
    expect((await incidentsApi.get('inc_1')).campaignCandidate).toBeUndefined();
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

  it('rejects malformed cost responses', async () => {
    vi.spyOn(httpClient, 'get').mockResolvedValue({ incidentId: 'inc_1', totals: {}, byRole: [], records: [] });
    await expect(incidentsApi.getCost('inc_1')).rejects.toThrow();
  });
});

describe('finalVerification contract (design §9)', () => {
  const sha = 'a'.repeat(64);

  it('parses the judge-verified record the backend sends', () => {
    const parsed = finalVerificationSchema.parse({
      findingId: 'fnd_1',
      diffSha256: sha,
      testCommandPassed: true,
      existingTestsUnmodified: true,
      judgeSessionId: 'js_1',
      judgeVerdict: 'fixed',
      verifiedOn: [{ targetId: 'hub', commitSha: 'abc1234', patched: true }],
    });
    expect(parsed.judgeVerdict).toBe('fixed');
  });

  it('never accepts a verification without a judge `fixed` ruling', () => {
    expect(
      finalVerificationSchema.safeParse({
        findingId: 'fnd_1',
        diffSha256: sha,
        testCommandPassed: true,
        existingTestsUnmodified: true,
        hiddenVariantsTried: 3,
        hiddenVariantsWon: 0,
      }).success,
    ).toBe(false);
  });
});
