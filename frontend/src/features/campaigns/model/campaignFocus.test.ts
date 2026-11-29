import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { CampaignFocusContext } from '../components/CampaignFocusContext';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { deriveCampaignFocus, eventMatchesFocus } from './campaignFocus';
import { projectExecution } from './campaignExecution';
import { campaignWorkspaceReducer as reduce, INITIAL_CAMPAIGN_WORKSPACE as initial, projectCampaign } from './campaignWorkspace';

const audit = DEMO_CAMPAIGNS[0];
const opened = reduce(initial, { type: 'open-demo', campaignId: audit.id });
const snapshot = projectCampaign(audit, null);

describe('S3-09 scoped cross-view investigation focus', () => {
  it('highlights only the selected candidate branch, not a sibling sharing an observation', () => {
    const state = reduce(opened, { type: 'focus-candidate', candidateId: 'demo-candidate-object-access' });
    const focus = deriveCampaignFocus(snapshot, state)!;
    expect(focus.candidateIds).toEqual(['demo-candidate-object-access']);
    expect(focus.sessionIds).toEqual(['authz', 'exploit']);
    expect(focus.sessionIds).not.toContain('race');
    expect(focus.observationIds).toContain('route-observation');
    expect(focus.evidenceIds).toContain('demo-control');
    expect(snapshot.events.filter((event) => eventMatchesFocus(event, focus)).map((event) => event.id)).toContain('d6');
  });

  it('derives task and observed-consumer relationships without inferring unrecorded consumption', () => {
    const focus = deriveCampaignFocus(snapshot, reduce(opened, { type: 'focus-task', taskId: 'ownership' }))!;
    expect(focus.candidateIds).toEqual(['demo-candidate-object-access']);
    expect(focus.sessionIds).toEqual(['authz', 'exploit']);
    const unconsumed = deriveCampaignFocus(snapshot, reduce(opened, { type: 'focus-observation', observationId: 'unconsumed-observation' }))!;
    expect(unconsumed.taskIds).toEqual([]);
    expect(unconsumed.candidateIds).toEqual([]);
    expect(unconsumed.sessionIds).toEqual(['surface']);
    const early = deriveCampaignFocus(projectCampaign(audit, 2), reduce(opened, { type: 'focus-observation', observationId: 'route-observation' }))!;
    expect(early.taskIds).toEqual([]);
    expect(early.candidateIds).toEqual([]);
  });

  it('replaces competing manual focus, preserving view/cursor and campaign isolation', () => {
    let state = reduce(opened, { type: 'focus-session', sessionId: 'race' });
    state = reduce(state, { type: 'focus-evidence', evidenceId: 'demo-control' });
    expect(state).toMatchObject({ focusedSessionId: null, focusedEvidenceId: 'demo-control', cursor: null, view: 'swarm' });
    expect(deriveCampaignFocus(snapshot, state)?.candidateIds).toEqual(['demo-candidate-object-access']);
    expect(reduce(state, { type: 'select-view', view: 'execution' }).focusedEvidenceId).toBe('demo-control');
    const other = reduce(state, { type: 'select-campaign', campaignId: 'demo-vex' });
    expect(other.focusedEvidenceId).toBeNull();
    expect(reduce(other, { type: 'select-campaign', campaignId: audit.id }).focusedEvidenceId).toBe('demo-control');
  });

  it('preserves a now-missing focus through seek and does not resolve another campaign', () => {
    const focused = reduce(opened, { type: 'focus-session', sessionId: 'authz' });
    const replay = reduce(focused, { type: 'seek', cursor: 0, eventCount: audit.events.length });
    const focus = deriveCampaignFocus(projectCampaign(audit, 0), replay)!;
    expect(replay.focusedSessionId).toBe('authz');
    expect(focus.available).toBe(false);
    expect(focus.sessionIds).toEqual([]);
    expect(projectCampaign(audit, 0).events.filter((event) => eventMatchesFocus(event, focus))).toEqual([]);
    const foreign = deriveCampaignFocus(projectCampaign(DEMO_CAMPAIGNS[1], null), focused)!;
    expect(foreign.available).toBe(false);
    expect(foreign.label).not.toContain('authz-prober');
  });

  it('keeps exact-session communication filtering and allows execution context from recorded task refs', () => {
    const focus = deriveCampaignFocus(snapshot, reduce(opened, { type: 'focus-session', sessionId: 'authz' }))!;
    expect(snapshot.events.filter((event) => eventMatchesFocus(event, focus)).map((event) => event.id)).toEqual(['d3']);
    expect(projectExecution(audit, 6, { scoped: true, taskIds: focus.taskIds })?.actions).toHaveLength(1);
    expect(projectExecution(audit, 6, { scoped: true, taskIds: [], candidateIds: [] })?.actions).toEqual([]);
  });

  it('renders scoped evidence and missing relationships without requests/callbacks or source mutation', () => {
    const before = JSON.stringify(snapshot);
    const state = reduce(opened, { type: 'focus-evidence', evidenceId: 'demo-control' });
    const onFocus = vi.fn();
    const html = renderToStaticMarkup(createElement(CampaignFocusContext, { focus: deriveCampaignFocus(snapshot, state), snapshot, onFocus }));
    expect(html).toContain('Sample independent control summary');
    expect(html).toContain('Focus candidate: Cross-account object access');
    expect(html).not.toContain('Focus candidate: Transition ordering hypothesis');
    const missing = renderToStaticMarkup(createElement(CampaignFocusContext, { focus: deriveCampaignFocus(snapshot, { ...opened, focusedEvidenceId: 'missing' }), snapshot, onFocus }));
    expect(missing).toContain('Selected evidence unavailable');
    expect(missing).toContain('No fallback or cross-campaign lookup');
    expect(onFocus).not.toHaveBeenCalled();
    expect(JSON.stringify(snapshot)).toBe(before);
  });
});
