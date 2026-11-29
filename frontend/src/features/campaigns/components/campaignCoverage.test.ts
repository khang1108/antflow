import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CoverageInspector, CoverageSummary } from './CampaignCoverage';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { campaignWorkspaceReducer as reduce, INITIAL_CAMPAIGN_WORKSPACE as initial, projectCampaign } from '../model/campaignWorkspace';

const audit = DEMO_CAMPAIGNS[0];

describe('S3-05 honest playbook coverage', () => {
  it('shows six versioned rows with partial, unknown and not-applicable outcomes', () => {
    const html = renderToStaticMarkup(createElement(CoverageInspector, { snapshot: projectCampaign(audit, null), onClose: () => undefined }));
    for (const row of audit.coverage ?? []) expect(html).toContain(row.id);
    expect(html).toContain('demo-1');
    expect(html).toContain('1 of 3 applicable playbooks completed; 1 applicability unknown');
    expect(html).toContain('not_applicable');
    expect(html).toContain('incomplete');
    expect(html).toContain('unknown');
    expect(html).not.toContain('100%');
  });

  it('keeps unrun/failed/no-finding distinct and cannot infer full coverage from Campaign status', () => {
    const record = { ...audit, status: 'Completed' as const, outcome: 'No findings' };
    const snapshot = projectCampaign(record, 0);
    expect(snapshot.coverageSummary.completed).toBe(0);
    const html = renderToStaticMarkup(createElement(CoverageInspector, { snapshot, onClose: () => undefined }));
    expect(html).toContain('not_run');
    expect(html).not.toContain('Sample investigation finished');
    expect(projectCampaign({ ...record, status: 'Failed' }, null).coverageSummary.completed).toBe(1);
  });

  it('shows missing inventory vs explicit empty records without fabricating a percentage', () => {
    const onInspect = vi.fn();
    const missing = renderToStaticMarkup(createElement(CoverageSummary, { snapshot: projectCampaign({ ...audit, coverage: undefined }, null), onInspect }));
    expect(missing).toContain('Inventory unavailable');
    const empty = renderToStaticMarkup(createElement(CoverageSummary, { snapshot: projectCampaign({ ...audit, coverage: [] }, null), onInspect }));
    expect(empty).toContain('No coverage records');
    expect(empty).not.toContain('0/0');
    expect(onInspect).not.toHaveBeenCalled();
  });

  it('opens coverage without changing perspective or replay and returns to Communication', () => {
    const opened = reduce(initial, { type: 'open-demo', campaignId: audit.id });
    const state = { ...opened, cursor: 2, focusedObservationId: 'route-observation' };
    const inspected = reduce(state, { type: 'inspect-coverage', open: true });
    expect(inspected).toMatchObject({ inspector: 'coverage', focusedObservationId: null, cursor: 2, view: 'swarm' });
    expect(reduce(inspected, { type: 'inspect-coverage', open: false }).inspector).toBe('communication');
    const switched = reduce(inspected, { type: 'select-campaign', campaignId: 'demo-vex' });
    expect(switched.inspector).toBe('communication');
    expect(reduce(switched, { type: 'select-campaign', campaignId: audit.id }).inspector).toBe('coverage');
  });
});
