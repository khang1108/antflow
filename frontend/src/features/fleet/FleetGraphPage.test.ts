import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { FleetGraphPage } from './FleetGraphPage';

function renderPageText() {
  return renderToStaticMarkup(createElement(FleetGraphPage)).replace(/<[^>]+>/g, '');
}

describe('Fleet Knowledge Graph concise copy (#35)', () => {
  it('summarizes service connections, CVE reachability, and response planning without protocol jargon', () => {
    const text = renderPageText();
    expect(text).toContain('Service connections, CVE reachability, and response planning.');
    expect(text).not.toContain('HTTP, Kafka, MQ, gRPC');
  });

  it('shows the all-services breadcrumb without technical level labels', () => {
    const text = renderPageText();
    expect(text).toContain('All Services');
    expect(text).not.toContain('L1 Fleet Topology');
  });

  it('keeps CVE lookup and its controls without the stack suffix', () => {
    const text = renderPageText();
    expect(text).toContain('CVE Package Lookup');
    expect(text).not.toContain('(TS &amp; Python)');
    expect(text).toContain('Symbol (optional)');
    expect(text).toContain('Find Affected Services');
    expect(text).toContain('Rescan Fleet');
    expect(text).toContain('Add Repo');
  });
});
