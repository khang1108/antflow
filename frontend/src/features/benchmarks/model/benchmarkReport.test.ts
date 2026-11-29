import { describe, expect, it } from 'vitest';
import { DEMO_BENCHMARK_REPORT } from '../data/demoBenchmarkReport';
import { formatBenchmarkRate, parseBenchmarkReport } from './benchmarkReport';

describe('validated read-only benchmark records', () => {
  it('preserves true zero and unknown denominators, rejects impossible values safely', () => {
    expect(formatBenchmarkRate({ numerator: 0, denominator: 10 })).toContain('0.0%');
    expect(formatBenchmarkRate({ numerator: 0, denominator: null })).toContain('unavailable');
    expect(parseBenchmarkReport(DEMO_BENCHMARK_REPORT).report?.mode).toBe('demo');
    expect(parseBenchmarkReport({ ...DEMO_BENCHMARK_REPORT, discovery: [{ target: 'synthetic', tier: 'T1', recall: { numerator: 3, denominator: 2 }, precision: { numerator: 0, denominator: null } }] }).report).toBeNull();
    expect(parseBenchmarkReport({ secret: 'never-echo-this-marker' }).error).not.toContain('never-echo-this-marker');
  });
});
