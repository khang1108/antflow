import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DEMO_BENCHMARK_REPORT } from '../data/demoBenchmarkReport';
import { DiscoveryAdvisoryReport } from './DiscoveryAdvisoryReport';

describe('recorded benchmark presentation', () => {
  it('renders partial confusion without inventing zeros and keeps missed exploitable separate', () => {
    const html = renderToStaticMarkup(createElement(DiscoveryAdvisoryReport, { report: DEMO_BENCHMARK_REPORT }));
    expect(html).toContain('Missed exploitable');
    expect(html).toContain('Unknown');
    expect(html).toContain('1/2 (50.0%)');
    expect(html).toContain('Unknown denominator');
  });
});
