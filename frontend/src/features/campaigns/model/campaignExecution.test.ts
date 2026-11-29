import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CampaignExecution } from '../components/CampaignExecution';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { projectExecution } from './campaignExecution';
import { projectCampaign } from './campaignWorkspace';

const audit = DEMO_CAMPAIGNS[0];

describe('S3-08 scoped execution projection', () => {
  it('copies only in-sandbox static nodes/edges and never mutates the original graph', () => {
    const before = JSON.stringify(audit.execution);
    const context = projectExecution(audit, 6)!;
    expect(context.graph?.nodes).toHaveLength(4);
    expect(context.graph?.edges).toHaveLength(2);
    expect(JSON.stringify(context)).not.toContain('Out-of-sandbox topology node');
    for (const edge of context.graph?.edges ?? []) {
      expect(context.graph?.nodes.some((node) => node.id === edge.source)).toBe(true);
      expect(context.graph?.nodes.some((node) => node.id === edge.target)).toBe(true);
    }
    expect(context.graph).not.toBe(audit.execution?.graph);
    expect(JSON.stringify(audit.execution)).toBe(before);
  });

  it('keeps observed actions separate from unmapped actions and never guesses a path', () => {
    const context = projectExecution(audit, 6)!;
    expect(context.actions.find((action) => action.id === 'demo-object-read')).toMatchObject({ mapping: 'observed', nodeId: 'object-route' });
    const unmapped = context.actions.find((action) => action.id === 'demo-unmapped-query');
    expect(unmapped?.mapping).toBe('unmapped');
    expect(unmapped?.nodeId).toBeUndefined();
    expect(context.actions.every((action) => action.traceRef === undefined)).toBe(true);
    expect(projectCampaign({ ...audit, verifiers: [] }, null).confirmedCandidates).toEqual([]);
  });

  it('filters by investigation focus and only expands inside sandbox inventory', () => {
    const candidateId = 'demo-candidate-transition';
    const focused = projectExecution(audit, 6, { candidateId })!;
    expect(focused.actions).toHaveLength(1);
    expect(focused.actions[0]?.mapping).toBe('unmapped');
    expect(focused.graph?.nodes.map((node) => node.id)).toEqual(['account-service']);
    const expanded = projectExecution(audit, 6, { candidateId, expanded: true })!;
    expect(expanded.actions).toHaveLength(2);
    expect(expanded.graph?.nodes).toHaveLength(4);
    expect(expanded.graph?.nodes.some((node) => node.id === 'other-service')).toBe(false);
    expect(projectExecution(audit, 6, { taskId: 'ownership' })?.actions).toHaveLength(1);
  });

  it('does not reveal future context/action/references through replay or a future focus', () => {
    expect(projectCampaign(audit, 0).execution).toBeNull();
    const early = projectExecution(audit, 2)!;
    expect(early.actions).toEqual([]);
    expect(early.graph?.nodes.flatMap((node) => node.candidateIds)).toEqual([]);
    const futureFocus = projectExecution(audit, 2, { candidateId: 'demo-candidate-object-access' })!;
    expect(futureFocus.graph?.nodes.map((node) => node.id)).toEqual(['account-service']);
    expect(futureFocus.actions).toEqual([]);
  });

  it('supports T2 inventory without extractor and T3 analysis without executable confirmation', () => {
    const t2 = projectExecution(DEMO_CAMPAIGNS[1], 2)!;
    expect(t2.graph).toBeNull();
    expect(t2.services[0]?.inventorySource).toBe('openapi');
    expect(t2.actions).toEqual([]);
    expect(projectExecution({ ...audit, tier: 'T3' }, 6)).toBeNull();
    expect(projectCampaign({ ...audit, tier: 'T3' }, null).confirmedCandidates).toEqual([]);
    expect(projectExecution({ ...audit, tier: undefined }, 6)).toBeNull();
  });

  it('renders truthful observed/unmapped/static/unknown labels without executing callbacks', () => {
    const onToggleExpanded = vi.fn();
    const render = (campaign = audit) => renderToStaticMarkup(createElement(CampaignExecution, { campaign, snapshot: projectCampaign(campaign, null), candidateId: null, expanded: false, onToggleExpanded }));
    const html = render();
    expect(html).toContain('Dashed edges are topology, not HTTP/DB request traces');
    expect(html).toContain('Observed action');
    expect(html).toContain('Unmapped action');
    expect(html).toContain('Trace unavailable');
    expect(html).not.toContain('Out-of-sandbox topology node');
    expect(render(DEMO_CAMPAIGNS[1])).toContain('Inventory-only fallback');
    expect(render(DEMO_CAMPAIGNS[2])).toContain('Analysis only · T3');
    expect(onToggleExpanded).not.toHaveBeenCalled();
  });
});
