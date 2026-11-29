import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CampaignBlackboard, ObservationInspector } from './CampaignBlackboard';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { campaignWorkspaceReducer as reduce, INITIAL_CAMPAIGN_WORKSPACE as initial, projectCampaign } from '../model/campaignWorkspace';

const audit = DEMO_CAMPAIGNS[0];
const renderInspector = (cursor: number | null, id = 'route-observation') => renderToStaticMarkup(createElement(ObservationInspector, { snapshot: projectCampaign(audit, cursor), selectedId: id, onClose: () => undefined }));

describe('S3-04 recorded Blackboard provenance', () => {
  it('does not infer consumption from publication or shared references', () => {
    const html = renderInspector(2);
    expect(html).toContain('surface-mapper');
    expect(html).toContain('No recorded consumers');
    expect(html).not.toContain('authz-prober');
    expect(html).not.toContain('state-race-hunter');
    expect(renderInspector(3)).toContain('authz-prober');
    expect(renderInspector(3)).not.toContain('state-race-hunter');
    expect(renderInspector(4)).toContain('state-race-hunter');
  });

  it('shows an unavailable evidence relation and no invented consumer', () => {
    const html = renderInspector(null, 'unconsumed-observation');
    expect(html).toContain('No recorded consumers');
    expect(html).toContain('Evidence unavailable: demo-missing-evidence');
    expect(html).toContain('No authorized evidence content supplied');
    expect(html).not.toContain('href=');
  });

  it('does not expose an observation before publication or resolve another campaign', () => {
    expect(renderInspector(1)).toContain('Selected observation unavailable in this snapshot');
    expect(renderInspector(1)).not.toContain('An object route accepts');
    const html = renderToStaticMarkup(createElement(ObservationInspector, { snapshot: projectCampaign(DEMO_CAMPAIGNS[1], null), selectedId: 'route-observation', onClose: () => undefined }));
    expect(html).toContain('Selected observation unavailable');
    expect(html).not.toContain('surface-mapper');
  });

  it('renders compact records and never dispatches during observation/projection', () => {
    const onInspect = vi.fn();
    const html = renderToStaticMarkup(createElement(CampaignBlackboard, { snapshot: projectCampaign(audit, null), selectedId: null, onInspect }));
    expect(html).toContain('2 published');
    expect(html).toContain('2 recorded consumers');
    expect(html).toContain('0 recorded consumers');
    expect(onInspect).not.toHaveBeenCalled();
  });

  it('restores observation selection by campaign and preserves it across replay for an explicit unavailable state', () => {
    const opened = reduce(initial, { type: 'open-demo', campaignId: audit.id });
    const focused = reduce(opened, { type: 'focus-observation', observationId: 'route-observation' });
    const other = reduce(focused, { type: 'select-campaign', campaignId: 'demo-vex' });
    expect(other.focusedObservationId).toBeNull();
    expect(reduce(other, { type: 'select-campaign', campaignId: audit.id }).focusedObservationId).toBe('route-observation');
    expect(reduce(focused, { type: 'seek', cursor: 0, eventCount: audit.events.length }).focusedObservationId).toBe('route-observation');
  });
});
