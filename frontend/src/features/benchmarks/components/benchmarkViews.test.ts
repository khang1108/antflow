import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DEMO_BENCHMARK_REPORT } from '../data/demoBenchmarkReport';
import { DiscoveryAdvisoryReport } from './DiscoveryAdvisoryReport';
import { OracleFixFeedbackReport } from './OracleFixFeedbackReport';
import { BenchmarkProvenance } from './BenchmarkProvenance';
import { benchmarkProtocolLimitations } from '../model/benchmarkReport';

describe('recorded benchmark presentation', () => {
  it('does not fabricate provider/run/CI/cost provenance and preserves supplied zero', () => {
    const html = renderToStaticMarkup(createElement(BenchmarkProvenance, { report: { ...DEMO_BENCHMARK_REPORT, costUsd: 0, durationMs: 0 } }));
    expect(html).toContain('at least three runs');
    expect(html).toContain('at least two providers');
    expect(html).toContain('No interval is computed');
    expect(html).toContain('<dt>costUsd</dt><dd>0</dd>');
    expect(benchmarkProtocolLimitations(DEMO_BENCHMARK_REPORT).length).toBeGreaterThan(0);
  });
  it('keeps real sample zero distinct from unknown and incomparable feedback from improvement', () => {
    const html = renderToStaticMarkup(createElement(OracleFixFeedbackReport, { report: DEMO_BENCHMARK_REPORT }));
    expect(html).toContain('0/2 (0.0%)');
    expect(html).toContain('Unknown denominator');
    expect(html).toContain('conditions incomparable');
    expect(html).toContain('Held-out bypass');
  });
  it('renders partial confusion without inventing zeros and keeps missed exploitable separate', () => {
    const html = renderToStaticMarkup(createElement(DiscoveryAdvisoryReport, { report: DEMO_BENCHMARK_REPORT }));
    expect(html).toContain('Missed exploitable');
    expect(html).toContain('Unknown');
    expect(html).toContain('1/2 (50.0%)');
    expect(html).toContain('Unknown denominator');
  });
});
