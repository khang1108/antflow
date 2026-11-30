import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { HeroWelcomeBanner } from './HeroWelcomeBanner';
import { HeroKpiStrip } from './HeroKpiStrip';
import { GatewayTrafficChart } from './GatewayTrafficChart';
import { PriorityActionQueue } from './PriorityActionQueue';
import { OverviewPage } from './OverviewPage';
import { httpClient } from '@/shared/auth/authClient';
import {
  telemetryApi,
  telemetryDashboardResponseSchema,
  telemetryWindowSchema,
  type TelemetryDashboardResponse,
} from '@/shared/api/telemetryApi';
import {
  buildPipelineFunnelSummary,
  buildSmoothAreaPath,
  buildSmoothLinePath,
  buildSparklineGeometry,
  extractFirstName,
  formatCompactNumber,
  formatCountdown,
  formatDurationMs,
  formatPct,
  formatShortDate,
  formatUsd,
  getGreetingForHour,
  toPercentWidth,
} from './telemetryFormatters';

function makeSampleDashboard(
  overrides: Partial<TelemetryDashboardResponse> = {},
): TelemetryDashboardResponse {
  return {
    generatedAt: '2026-11-25T15:00:00.000Z',
    window: '24h',
    windowSeconds: 86_400,
    bucketSeconds: 3_600,
    selectedTargetId: null,
    targets: [
      {
        id: 't-1',
        targetId: 'finledger-pay',
        displayName: 'FinLedger Pay',
        auditSchedule: 'weekly',
      },
    ],
    subsystems: {
      gateway: {
        servingTargetsCount: 2,
        activeBlockRulesCount: 1,
        canaryActiveCount: 1,
        currentRps: 14.5,
      },
      watchdog: {
        enabled: true,
        trackedAdvisoriesCount: 12,
      },
      anomalyDetector: {
        enabled: true,
        openClustersCount: 1,
      },
      sandbox: {
        maxConcurrent: 2,
        runsInWindow: 7,
        totalDurationMsInWindow: 18_400,
      },
    },
    alerts: {
      pendingApprovalsCount: 1,
      pendingContainmentCount: 1,
      expiringContainmentCount: 0,
      escalatedIncidentsCount: 0,
      activeRolloutsCount: 1,
    },
    kpis: {
      m1Exposure: {
        measuredIncidents: 3,
        openIncidentsCount: 2,
        medianToContainmentMs: 12_000,
        medianToVerifiedFixMs: 95_000,
        medianToProtectedMs: null,
        industryBenchmarkDays: 43,
      },
      m2m3Shield: {
        totalRequests: 1200,
        blockedRequests: 120,
        attackerRequests: 120,
        attackerBlocked: 118,
        attackerSucceeded: 2,
        attackBlockRatePct: 98.3,
        attackerPassRatePct: 1.7,
        legitRequests: 1080,
        legitBlocked: 0,
        falsePositiveRatePct: 0,
        activeContainmentCount: 1,
      },
      m4m5Trust: {
        totalTrustEvaluations: 5,
        verifiedCount: 4,
        rejectedCount: 1,
        passRatePct: 80,
        round1FindingsCount: 4,
        round1BypassedCount: 1,
        round1BypassRatePct: 25,
        gateRejectionsByGate: {
          G1: 0,
          G2: 0,
          G3: 1,
          G4: 0,
          G5: 0,
          G6: 0,
          G7: 0,
        },
        latestBench: {
          targetId: 'minibank-mobile',
          badCaught: 6,
          badTotal: 6,
          falseRejects: 0,
          goodTotal: 4,
          baselineBadCaught: 2,
          completedAt: '2026-11-25T14:00:00.000Z',
        },
      },
      m6Rollout: {
        totalRollouts: 2,
        passedCount: 1,
        rolledBackCount: 1,
        activeCount: 0,
        medianRollbackLatencyMs: 650,
      },
      m7m8Operations: {
        inputTokens: 45_000,
        outputTokens: 12_500,
        estimatedUsd: 0.42,
        sandboxRuns: 7,
        sandboxMs: 18_400,
        avgUsdPerIncident: 0.14,
        deterministicZeroTokenFixes: 2,
        totalVerifiedFixes: 4,
        iamDeniedCount: 3,
        iamUnauthorizedSuccessCount: 0,
      },
    },
    kpiSeries: {
      m1ContainmentMs: [18_000, 12_000, 9_500],
      m4TrustPassRatePct: [66.7, 100],
      m7SpendUsd: [0, 0.12, 0.3],
    },
    trafficSeries: {
      buckets: [
        {
          bucketStart: '2026-11-25T14:00:00.000Z',
          bucketEnd: '2026-11-25T15:00:00.000Z',
          totalRequests: 500,
          legitRequests: 450,
          legitBlocked: 0,
          attackerBlocked: 49,
          attackerPassed: 1,
          error5xxCount: 0,
          p95LatencyMs: 24.5,
        },
      ],
      markers: [
        {
          id: 'm-1',
          occurredAt: '2026-11-25T14:30:00.000Z',
          kind: 'containment_activated',
          label: 'Containment armed',
          incidentId: 'inc-1',
          targetId: 'finledger-pay',
        },
      ],
    },
    pipelineFunnel: {
      bySource: { cve: 4, audit: 5, runtime: 1 },
      stages: {
        totalIntake: 10,
        filteredNoise: 3,
        activeInvestigation: 2,
        containedOrCanary: 2,
        awaitingHumanOrPrOpen: 1,
        resolved: 2,
        escalatedOrFailed: 0,
      },
    },
    activeDefenses: {
      containmentShields: [
        {
          id: 'ca-1',
          incidentId: 'inc-1',
          targetId: 'finledger-pay',
          status: 'active',
          activatedAt: '2026-11-25T14:30:00.000Z',
          expiresAt: '2026-11-26T14:30:00.000Z',
          ruleSummary: 'Block prototype pollution key __proto__ on POST /api/split',
        },
      ],
      recentRollouts: [],
      openAnomalyClusters: [],
      pendingApprovals: [
        {
          id: 'apr-1',
          incidentId: 'inc-1',
          findingId: 'fnd-1',
          targetId: 'finledger-pay',
          githubRepo: 'example/finledger-pay',
          branchName: 'antflow/fix-inc1-fnd1',
          expiresAt: '2026-11-26T14:30:00.000Z',
          createdAt: '2026-11-25T14:30:00.000Z',
        },
      ],
    },
    workforceTelemetry: [
      {
        workerId: 'w-red',
        slug: 'red-team-operator',
        displayName: 'Rex',
        roleTitle: 'Red Team Operator',
        department: 'Offensive Security',
        lifecycleState: 'active',
        tier: 'strong',
        activeIncidentId: 'inc-1',
        activeIncidentTitle: 'Prototype pollution in split service',
        inputTokens: 20_000,
        outputTokens: 5_000,
        estimatedUsd: 0.25,
        sandboxRuns: 4,
        sandboxMs: 10_000,
      },
    ],
    liveFeed: [
      {
        id: 'lf-1',
        occurredAt: '2026-11-25T14:55:00.000Z',
        category: 'adversarial',
        tone: 'success',
        actorLabel: 'Trust Gate',
        headline: 'Verified patch held against 4 held-out bypass variants',
        detail: 'G1–G7 passed',
        incidentId: 'inc-1',
        targetId: 'finledger-pay',
      },
    ],
    recentOperations: [
      {
        id: 'inc-1',
        title: 'Prototype pollution in split service',
        targetId: 'finledger-pay',
        source: 'audit',
        severity: 'high',
        status: 'contained_remediating',
        progressPct: 68,
        workerSlugs: ['recon-threat-modeler', 'red-team-verifier', 'patch-engineer'],
        openedAt: '2026-11-24T10:00:00.000Z',
        updatedAt: '2026-11-25T14:55:00.000Z',
      },
    ],
    ...overrides,
  };
}

describe('Telemetry Dashboard Wire Contract & Formatters', () => {
  it('validates telemetry windows and full dashboard payload including nullable honest states', () => {
    expect(telemetryWindowSchema.parse('15m')).toBe('15m');
    expect(telemetryWindowSchema.parse('30d')).toBe('30d');
    expect(() => telemetryWindowSchema.parse('1y')).toThrow();

    const parsed = telemetryDashboardResponseSchema.parse(makeSampleDashboard());
    expect(parsed.kpis.m1Exposure.medianToProtectedMs).toBeNull();
    expect(parsed.kpis.m7m8Operations.iamUnauthorizedSuccessCount).toBe(0);

    const nullKpisSample = makeSampleDashboard({
      kpis: {
        m1Exposure: {
          measuredIncidents: 0,
          openIncidentsCount: 0,
          medianToContainmentMs: null,
          medianToVerifiedFixMs: null,
          medianToProtectedMs: null,
          industryBenchmarkDays: 43,
        },
        m2m3Shield: {
          totalRequests: 0,
          blockedRequests: 0,
          attackerRequests: 0,
          attackerBlocked: 0,
          attackerSucceeded: 0,
          attackBlockRatePct: null,
          attackerPassRatePct: null,
          legitRequests: 0,
          legitBlocked: 0,
          falsePositiveRatePct: null,
          activeContainmentCount: 0,
        },
        m4m5Trust: {
          totalTrustEvaluations: 0,
          verifiedCount: 0,
          rejectedCount: 0,
          passRatePct: null,
          round1FindingsCount: 0,
          round1BypassedCount: 0,
          round1BypassRatePct: null,
          gateRejectionsByGate: { G1: 0, G2: 0, G3: 0, G4: 0, G5: 0, G6: 0, G7: 0 },
          latestBench: null,
        },
        m6Rollout: {
          totalRollouts: 0,
          passedCount: 0,
          rolledBackCount: 0,
          activeCount: 0,
          medianRollbackLatencyMs: null,
        },
        m7m8Operations: {
          inputTokens: 0,
          outputTokens: 0,
          estimatedUsd: 0,
          sandboxRuns: 0,
          sandboxMs: 0,
          avgUsdPerIncident: null,
          deterministicZeroTokenFixes: 0,
          totalVerifiedFixes: 0,
          iamDeniedCount: 0,
          iamUnauthorizedSuccessCount: 0,
        },
      },
    });
    expect(telemetryDashboardResponseSchema.parse(nullKpisSample).kpis.m4m5Trust.latestBench).toBeNull();
  });

  it('rejects non-zero iamUnauthorizedSuccessCount or out-of-range percentages', () => {
    const bad = makeSampleDashboard();
    const invalidIam = {
      ...bad,
      kpis: {
        ...bad.kpis,
        m7m8Operations: {
          ...bad.kpis.m7m8Operations,
          iamUnauthorizedSuccessCount: 1,
        },
      },
    };
    expect(() => telemetryDashboardResponseSchema.parse(invalidIam)).toThrow();

    const invalidPct = {
      ...bad,
      kpis: {
        ...bad.kpis,
        m2m3Shield: {
          ...bad.kpis.m2m3Shield,
          attackBlockRatePct: 105,
        },
      },
    };
    expect(() => telemetryDashboardResponseSchema.parse(invalidPct)).toThrow();
  });

  it('calls the locked telemetry endpoint with query parameters via httpClient.get', async () => {
    const sample = makeSampleDashboard({ selectedTargetId: 'finledger-pay', window: '1h' });
    const spy = vi.spyOn(httpClient, 'get').mockResolvedValueOnce(sample);

    const res = await telemetryApi.getDashboard({ window: '1h', targetId: 'finledger-pay' });
    expect(spy).toHaveBeenCalledWith(
      '/security/telemetry/dashboard?window=1h&targetId=finledger-pay',
      { signal: undefined },
    );
    expect(res.selectedTargetId).toBe('finledger-pay');
    spy.mockRestore();
  });

  it('formats durations, percentages, USD spend, compact numbers, and percentages honestly', () => {
    expect(formatDurationMs(null)).toBe('—');
    expect(formatDurationMs(undefined)).toBe('—');
    expect(formatDurationMs(420)).toBe('420ms');
    expect(formatDurationMs(4200)).toBe('4.2s');
    expect(formatDurationMs(45_000)).toBe('45s');
    expect(formatDurationMs(125_000)).toBe('2m 5s');
    expect(formatDurationMs(3_720_000)).toBe('1h 2m');
    expect(formatDurationMs(90_000_000)).toBe('1d 1h');

    expect(formatPct(null)).toBe('—');
    expect(formatPct(100)).toBe('100%');
    expect(formatPct(98.34)).toBe('98.3%');
    expect(formatPct(0)).toBe('0%');

    expect(formatUsd(null)).toBe('—');
    expect(formatUsd(0)).toBe('$0.00');
    expect(formatUsd(0.0025)).toBe('$0.0025');
    expect(formatUsd(0.42)).toBe('$0.42');
    expect(formatUsd(1240)).toBe('$1,240');

    expect(formatCompactNumber(842)).toBe('842');
    expect(formatCompactNumber(12_400)).toBe('12.4K');
    expect(formatCompactNumber(2_500_000)).toBe('2.5M');

    expect(toPercentWidth(0, 10)).toBe(0);
    expect(toPercentWidth(5, 0)).toBe(0);
    expect(toPercentWidth(3, 10)).toBe(30);
    expect(toPercentWidth(20, 10)).toBe(100);
  });

  it('computes shield expiry countdowns and pipeline funnel math without division by zero', () => {
    const now = Date.parse('2026-11-25T15:00:00.000Z');
    expect(formatCountdown('2026-11-25T14:59:00.000Z', now)).toEqual({
      label: 'Expired',
      tone: 'rose',
      expired: true,
    });
    expect(formatCountdown('2026-11-25T15:30:00.000Z', now)).toEqual({
      label: '30m left',
      tone: 'amber',
      expired: false,
    });
    expect(formatCountdown('2026-11-25T20:15:00.000Z', now)).toEqual({
      label: '5h 15m left',
      tone: 'emerald',
      expired: false,
    });

    const emptyFunnel = buildPipelineFunnelSummary({
      bySource: { cve: 0, audit: 0, runtime: 0 },
      stages: {
        totalIntake: 0,
        filteredNoise: 0,
        activeInvestigation: 0,
        containedOrCanary: 0,
        awaitingHumanOrPrOpen: 0,
        resolved: 0,
        escalatedOrFailed: 0,
      },
    });
    expect(emptyFunnel.totalIntake).toBe(0);
    expect(emptyFunnel.sources.every((s) => s.sharePct === null)).toBe(true);
    expect(emptyFunnel.stages.every((s) => s.sharePct === null)).toBe(true);

    const activeFunnel = buildPipelineFunnelSummary(makeSampleDashboard().pipelineFunnel);
    expect(activeFunnel.sources[0]?.sharePct).toBe(40);
    expect(activeFunnel.stages.find((s) => s.key === 'resolved')?.sharePct).toBe(20);
  });

  it('validates recentOperations contracts including edge constraints', () => {
    const parsed = telemetryDashboardResponseSchema.parse(makeSampleDashboard());
    expect(parsed.recentOperations).toHaveLength(1);
    expect(parsed.recentOperations[0]?.workerSlugs).toEqual([
      'recon-threat-modeler',
      'red-team-verifier',
      'patch-engineer',
    ]);

    const badProgress = makeSampleDashboard({
      recentOperations: [
        {
          id: 'inc-bad',
          title: 'Invalid progress',
          targetId: 'finledger-pay',
          source: 'cve',
          severity: 'critical',
          status: 'escalated',
          progressPct: 120,
          workerSlugs: [],
          openedAt: '2026-11-25T10:00:00.000Z',
          updatedAt: '2026-11-25T10:00:00.000Z',
        },
      ],
    });
    expect(() => telemetryDashboardResponseSchema.parse(badProgress)).toThrow();
  });

  it('parses activeDefenses.pendingApprovals and kpiSeries with defaults and range validation', () => {
    const sample = makeSampleDashboard();
    const parsed = telemetryDashboardResponseSchema.parse(sample);
    expect(parsed.activeDefenses.pendingApprovals).toHaveLength(1);
    expect(parsed.activeDefenses.pendingApprovals[0]?.githubRepo).toBe('example/finledger-pay');
    expect(parsed.kpiSeries).toEqual({
      m1ContainmentMs: [18_000, 12_000, 9_500],
      m4TrustPassRatePct: [66.7, 100],
      m7SpendUsd: [0, 0.12, 0.3],
    });

    // Resilient defaults when older wire payload omits pendingApprovals & kpiSeries
    const { kpiSeries: _omitSeries, activeDefenses, ...rest } = sample;
    void _omitSeries;
    const { pendingApprovals: _omitApprovals, ...legacyDefenses } = activeDefenses;
    void _omitApprovals;
    const legacyParsed = telemetryDashboardResponseSchema.parse({
      ...rest,
      activeDefenses: legacyDefenses,
    });
    expect(legacyParsed.activeDefenses.pendingApprovals).toEqual([]);
    expect(legacyParsed.kpiSeries).toEqual({
      m1ContainmentMs: [],
      m4TrustPassRatePct: [],
      m7SpendUsd: [],
    });

    // Reject invalid ranges in kpiSeries
    expect(() =>
      telemetryDashboardResponseSchema.parse({
        ...sample,
        kpiSeries: { ...sample.kpiSeries, m1ContainmentMs: [-5] },
      }),
    ).toThrow();
    expect(() =>
      telemetryDashboardResponseSchema.parse({
        ...sample,
        kpiSeries: { ...sample.kpiSeries, m4TrustPassRatePct: [101] },
      }),
    ).toThrow();
    expect(() =>
      telemetryDashboardResponseSchema.parse({
        ...sample,
        kpiSeries: { ...sample.kpiSeries, m7SpendUsd: [-0.01] },
      }),
    ).toThrow();
  });

  it('builds smooth cubic-bezier spline and sparkline paths with flat fallback when unmeasured', () => {
    expect(buildSmoothLinePath([])).toBe('');
    expect(buildSmoothLinePath([{ x: 10, y: 20 }])).toBe('M 10.0 20.0');

    const pts = [
      { x: 0, y: 30 },
      { x: 20, y: 10 },
      { x: 40, y: 25 },
    ];
    const line = buildSmoothLinePath(pts);
    expect(line).toContain('M 0.0 30.0 C');
    expect(line).toContain('40.0 25.0');

    const area = buildSmoothAreaPath(pts, 40);
    expect(area.endsWith('L 40.0 40.0 L 0.0 40.0 Z')).toBe(true);

    const flatSpark = buildSparklineGeometry([0, 0, 0]);
    expect(flatSpark.hasSignal).toBe(false);
    expect(flatSpark.areaPath).toBe('');
    expect(flatSpark.endPoint).toBeNull();

    const liveSpark = buildSparklineGeometry([4, 12, 8, 20], 84, 38, 5);
    expect(liveSpark.hasSignal).toBe(true);
    expect(liveSpark.linePath).toContain('C');
    expect(liveSpark.areaPath).toContain('Z');
    expect(liveSpark.endPoint).not.toBeNull();
    expect(liveSpark.endPoint?.x).toBeCloseTo(79, 1);
    expect(liveSpark.endPoint?.y).toBeCloseTo(5, 1);
  });

  it('formats greetings, first names, and short dates', () => {
    expect(getGreetingForHour(8)).toBe('Good morning');
    expect(getGreetingForHour(14)).toBe('Good afternoon');
    expect(getGreetingForHour(21)).toBe('Good evening');

    expect(extractFirstName('Huy Nguyen')).toBe('Huy');
    expect(extractFirstName('  ')).toBe('Operator');
    expect(extractFirstName(null)).toBe('Operator');

    expect(formatShortDate('2026-11-25T10:00:00.000Z')).toMatch(/25 Nov/);
    expect(formatShortDate('invalid')).toBe('—');
  });
});

describe('Overview concise presentation (#34)', () => {
  it('keeps the banner greeting without subsystem badges', () => {
    const html = renderToStaticMarkup(createElement(HeroWelcomeBanner, { displayName: 'Huy Nguyen' }));
    expect(html).toContain('Huy');
    expect(html).toContain('Guard every release.');
    expect(html).not.toContain('Live subsystem posture');
    for (const label of ['Gateway', 'Watchdog', 'Anomaly', 'Sandbox']) {
      expect(html).not.toContain(label);
    }
  });

  it('keeps KPI names and measured values without internal metric codes', () => {
    const sample = makeSampleDashboard();
    const html = renderToStaticMarkup(createElement(HeroKpiStrip, { kpis: sample.kpis }));
    for (const label of ['Exposure Window', 'Gateway Defense', 'Trust Gate Rigor', 'Workforce Spend']) {
      expect(html).toContain(label);
    }
    for (const value of ['12s', '98.3%', '80%', '$0.42']) {
      expect(html).toContain(value);
    }
    expect(html).not.toMatch(/\bM[1-8]\b/);
  });

  it('shortens chart copy while retaining the legend and time filter', () => {
    const sample = makeSampleDashboard();
    const html = renderToStaticMarkup(createElement(GatewayTrafficChart, {
      ...sample.trafficSeries,
      window: '24h',
      onWindowChange: () => undefined,
      onNavigate: () => undefined,
      onOpenIncident: () => undefined,
    }));
    expect(html).toContain('Security Traffic</h2>');
    expect(html).toContain('Requests and attacks over time.');
    expect(html).not.toContain('Legitimate flow, blocked threats, and defense milestones over time');
    for (const label of ['Legit Traffic', 'Blocked Attacks', 'Passed Attacks', 'Chart time window']) {
      expect(html).toContain(label);
    }
    expect(html).toContain('Containment armed');
  });

  it.each([0, 1, 2])('uses a concise action summary for %i items needing review', (count) => {
    const sample = makeSampleDashboard();
    const dashboard = makeSampleDashboard({
      alerts: {
        pendingApprovalsCount: count,
        pendingContainmentCount: 0,
        expiringContainmentCount: 0,
        escalatedIncidentsCount: 0,
        activeRolloutsCount: 0,
      },
      recentOperations: [],
      activeDefenses: {
        containmentShields: [],
        recentRollouts: [],
        openAnomalyClusters: [],
        pendingApprovals: Array.from({ length: count }, (_, index) => ({
          ...sample.activeDefenses.pendingApprovals[0]!,
          id: `approval-${index}`,
        })),
      },
    });
    const html = renderToStaticMarkup(createElement(PriorityActionQueue, {
      dashboard,
      onNavigate: () => undefined,
      onOpenIncident: () => undefined,
    }));
    expect(html).toContain('Defense Status');
    expect(html).toContain(count > 0
      ? `${count} ${count === 1 ? 'item needs' : 'items need'} review.`
      : 'No pending reviews.');
    expect(html).not.toContain('Defense Posture Insights');
    expect(html).not.toContain('policy bounds');
    if (count > 0) expect(html).toContain('Draft PR approval');
  });

  it('does not claim reviews are clear before telemetry arrives', () => {
    const html = renderToStaticMarkup(createElement(PriorityActionQueue, {
      dashboard: null,
      onNavigate: () => undefined,
      onOpenIncident: () => undefined,
    }));
    expect(html).toContain('Awaiting telemetry.');
    expect(html).not.toContain('No pending reviews.');
  });

  it('removes the live badge but retains refresh and telemetry filters', () => {
    const html = renderToStaticMarkup(createElement(OverviewPage));
    expect(html).not.toContain('Live · 5s');
    expect(html).toContain('aria-label="Refresh telemetry"');
    expect(html).toContain('aria-label="Filter telemetry by target"');
    expect(html).toContain('Telemetry command sections');
  });
});
