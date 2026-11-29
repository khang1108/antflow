import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CandidateAttempts, CompletedAgents } from './CampaignAttempts';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { campaignWorkspaceReducer as reduce, INITIAL_CAMPAIGN_WORKSPACE as initial, projectCampaign } from '../model/campaignWorkspace';

const audit = DEMO_CAMPAIGNS[0];

describe('S3-07 attempts and completed session disclosures', () => {
  it('shows an earlier failed attempt and its independent retry without changing the candidate verdict', () => {
    const snapshot = projectCampaign(audit, null);
    const candidate = snapshot.candidates[0]!;
    const html = renderToStaticMarkup(createElement(CandidateAttempts, { candidate, snapshot, open: true, onToggle: () => undefined }));
    expect(html).toContain('object-first');
    expect(html).toContain('failed: Sample probe lacked');
    expect(html).toContain('object-second');
    expect(html).toContain('submitted: Synthetic candidate');
    expect(html).not.toContain('transition-first');
    expect(snapshot.confirmedCandidates).toHaveLength(1);
  });

  it('hides future results and supports an explicitly missing attempt relation', () => {
    const snapshot = projectCampaign(audit, 5);
    const candidate = snapshot.candidates[0]!;
    const html = renderToStaticMarkup(createElement(CandidateAttempts, { candidate, snapshot, open: true, onToggle: () => undefined }));
    expect(html).toContain('In progress · no result recorded');
    expect(html).not.toContain('Synthetic candidate evidence submitted');
    const missing = renderToStaticMarkup(createElement(CandidateAttempts, { candidate: { ...candidate, attemptIds: ['missing'] }, snapshot, open: true, onToggle: () => undefined }));
    expect(missing).toContain('Attempt unavailable: missing');
  });

  it('collapses content but retains all completed sessions and graph lineage in the snapshot', () => {
    const snapshot = projectCampaign(audit, null);
    const closed = renderToStaticMarkup(createElement(CompletedAgents, { snapshot, open: false, onToggle: () => undefined, onFocus: () => undefined }));
    const open = renderToStaticMarkup(createElement(CompletedAgents, { snapshot, open: true, onToggle: () => undefined, onFocus: () => undefined }));
    expect(closed).toContain('Completed Agents (2)');
    expect(closed).not.toContain('Map sandbox routes');
    expect(open).toContain('surface-mapper');
    expect(open).toContain('exploit-author');
    expect(snapshot.sessions).toHaveLength(5);
    expect(snapshot.sessions.find((session) => session.id === 'exploit')?.parentId).toBe('authz');
  });

  it('persists separate candidate/agent groups across views and campaigns without moving replay', () => {
    let state = reduce(initial, { type: 'open-demo', campaignId: audit.id });
    state = reduce(state, { type: 'seek', cursor: 4, eventCount: audit.events.length });
    state = reduce(state, { type: 'toggle-group', groupId: 'attempts:demo-candidate-object-access' });
    state = reduce(state, { type: 'toggle-group', groupId: 'completed-agents' });
    expect(reduce(state, { type: 'select-view', view: 'evidence' }).expandedGroups).toEqual(state.expandedGroups);
    const other = reduce(state, { type: 'select-campaign', campaignId: 'demo-vex' });
    expect(other.expandedGroups).toEqual([]);
    expect(reduce(other, { type: 'select-campaign', campaignId: audit.id })).toMatchObject({ cursor: 4, expandedGroups: state.expandedGroups });
    expect(reduce(state, { type: 'toggle-group', groupId: 'completed-agents' }).expandedGroups).toEqual(['attempts:demo-candidate-object-access']);
  });
});
