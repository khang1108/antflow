import { describe, expect, it } from 'vitest';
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

import { makeSampleDashboard } from './testing/sampleDashboard';

describe('Telemetry Dashboard Wire Contract & Formatters', () => {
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
        inconclusive: 0,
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
