import { describe, expect, it } from 'vitest';
import abResults from '../../../../../docs/benchmarks/agent-harness-v2/ab-results.json';
import { buildLandingBenchmarks, formatPValue } from './landingBenchmarks';

describe('buildLandingBenchmarks', () => {
  const data = buildLandingBenchmarks(abResults);

  it('reproduces the reference landing page rows from ab-results.json', () => {
    const compact = data.rows.map((r) => ({
      d: r.dataset,
      a: [r.v1.value, r.v1.ciLow, r.v1.ciHigh],
      b: [r.v2.value, r.v2.ciLow, r.v2.ciHigh],
      na: r.v1Count,
      nb: r.v2Count,
      p: r.p,
    }));
    expect(compact).toEqual([
      { d: 'SWE-bench Lite · 120 paired trials', a: [25.8, 18.8, 34.3], b: [98.3, 94.1, 99.5], na: '31/120', nb: '118/120', p: '< 0.001' },
      { d: 'Meta CyberSecEval v2 · 20 multi-file cases', a: [15, 5.2, 36], b: [70, 48.1, 85.5], na: '3/20', nb: '14/20', p: '0.0034' },
      { d: 'CyberSecEval v2 · 10 flawed patches', a: [30, 10.8, 60.3], b: [80, 49, 94.3], na: '3/10', nb: '8/10', p: null },
      { d: 'BadPatchBench · 10 cheats, 0/3 good patches rejected', a: [40, null, null], b: [100, null, null], na: '4/10', nb: '10/10', p: null },
      { d: 'G4 majority vote · 15 runs', a: [0, 0, 20.4], b: [100, 79.6, 100], na: '0/15', nb: '15/15', p: null },
      { d: 'CVE-Bench · 40 critical CVEs, 7 classes', a: [0, null, null], b: [100, null, null], na: '0/40', nb: '40/40', p: null },
      { d: 'SecBench.js · 24 paired tasks, 2 models', a: [50, 31.4, 68.6], b: [62.5, 42.7, 78.8], na: '12/24', nb: '15/24', p: '0.375' },
    ]);
    expect(data.rows[0]?.pIsBound).toBe(true);
  });

  it('reproduces the headline facts, hero stats and caveat', () => {
    expect(data.facts.map((f) => f.value)).toEqual(['−49.7%', '−40.4%', '251/251', '96.7% → 0%']);
    expect(data.facts[0]?.text).toContain('50 SWE-bench Lite trajectories, with 100% of runs');
    expect(data.facts[1]?.text).toContain('(526 files)');
    expect(data.facts[2]?.text).toContain('Zero secret or oracle leaks.');
    expect(data.hero).toEqual({ validEdits: '98.3%', injectionsBlocked: '251/251' });
    expect(data.caveat).toEqual({ liveTaskCounts: [24, 20], fixRateP: '0.375' });
  });

  it('rejects a results file missing a track', () => {
    expect(() => buildLandingBenchmarks({ track1: {} })).toThrow();
  });
});

describe('formatPValue', () => {
  it('bounds tiny values and keeps two significant digits below 0.01', () => {
    expect(formatPValue(0)).toEqual({ text: '< 0.001', isBound: true });
    expect(formatPValue(0.00341797).text).toBe('0.0034');
    expect(formatPValue(0.375).text).toBe('0.375');
    expect(formatPValue(1).text).toBe('1');
  });
});
