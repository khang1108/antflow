import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CampaignHistory, CampaignWorkspace } from '../components/CampaignWorkspace';
import { CampaignSourceSimulator } from '../components/CampaignSourceState';
import { DEMO_CAMPAIGNS } from '../data/campaignDemo';
import { createDemoCampaignSource, type CampaignSourceSnapshot } from '../data/campaignSource';
import {
  campaignWorkspaceReducer as reduce,
  INITIAL_CAMPAIGN_WORKSPACE as initial,
  projectCampaign,
  shouldShowCampaignTab,
} from './campaignWorkspace';

const audit = DEMO_CAMPAIGNS[0];
const vex = DEMO_CAMPAIGNS[1];
const demo = reduce(initial, { type: 'open-demo', campaignId: audit.id });
const ready: CampaignSourceSnapshot = { status: 'ready', campaigns: DEMO_CAMPAIGNS };

describe('campaign workspace navigation', () => {
  it('does not introduce fake active campaigns on initial load', () => {
    expect(initial.officeView).toBe('campus');
    expect(initial.demoEnabled).toBe(false);
    expect(shouldShowCampaignTab(initial, DEMO_CAMPAIGNS)).toBe(false);
    expect(
      reduce(initial, { type: 'navigate', view: 'campaign' }).officeView,
    ).toBe('campus');
  });

  it('opens demo explicitly and discards all demo selection on exit', () => {
    expect(demo.officeView).toBe('campaign');
    expect(shouldShowCampaignTab(demo, DEMO_CAMPAIGNS)).toBe(true);
    expect(reduce(demo, { type: 'leave-demo' })).toEqual(initial);
  });

  it('starts a previously unseen campaign without another campaign’s replay and focus', () => {
    const replay = { ...demo, cursor: 3, focusedSessionId: 'authz' };
    expect(
      reduce(replay, { type: 'select-campaign', campaignId: vex.id }),
    ).toMatchObject({
      campaignId: vex.id,
      cursor: null,
      focusedSessionId: null,
    });
  });

  it('keeps a completed campaign visible while viewing, then hides its tab when leaving', () => {
    const completed = { ...demo, campaignId: vex.id };
    expect(shouldShowCampaignTab(completed, [vex])).toBe(true);
    expect(
      shouldShowCampaignTab(
        reduce(completed, { type: 'navigate', view: 'campus' }),
        [vex],
      ),
    ).toBe(false);
  });

  it('restores each campaign’s own focus, perspective and replay cursor', () => {
    const auditReplay = { ...demo, cursor: 2, focusedSessionId: 'authz', view: 'evidence' as const };
    let state = reduce(auditReplay, { type: 'select-campaign', campaignId: vex.id });
    state = reduce(state, { type: 'seek', cursor: 1, eventCount: vex.events.length });
    state = reduce(state, { type: 'focus-session', sessionId: 'vex-analyst' });
    expect(reduce(state, { type: 'select-campaign', campaignId: audit.id })).toMatchObject({ cursor: 2, focusedSessionId: 'authz', view: 'evidence' });
    const restored = reduce(reduce(state, { type: 'select-campaign', campaignId: audit.id }), { type: 'select-campaign', campaignId: vex.id });
    expect(restored).toMatchObject({ cursor: 1, focusedSessionId: 'vex-analyst', view: 'swarm' });
    expect(reduce(restored, { type: 'select-campaign', campaignId: vex.id })).toEqual(restored);
  });

  it('keeps the tab available while any concurrent campaign remains active', () => {
    const source = createDemoCampaignSource();
    source.enable();
    source.addCampaign();
    const history = reduce(demo, { type: 'navigate', view: 'history' });
    expect(source.getSnapshot().campaigns.filter((item) => item.status === 'Running')).toHaveLength(2);
    source.completeCampaign(audit.id);
    expect(shouldShowCampaignTab(history, source.getSnapshot().campaigns)).toBe(true);
    source.completeCampaign(source.getSnapshot().campaigns.at(-1)!.id);
    expect(shouldShowCampaignTab(history, source.getSnapshot().campaigns)).toBe(false);
  });

  it('does not navigate or steal focus when the source adds/completes campaigns', () => {
    const source = createDemoCampaignSource();
    source.enable();
    const browsing = { ...demo, officeView: 'history' as const, cursor: 2, focusedSessionId: 'authz' };
    source.addCampaign();
    expect(shouldShowCampaignTab(browsing, source.getSnapshot().campaigns)).toBe(true);
    expect(browsing.officeView).toBe('history');
    for (const campaign of source.getSnapshot().campaigns) source.completeCampaign(campaign.id);
    expect(shouldShowCampaignTab(demo, source.getSnapshot().campaigns)).toBe(true);
    expect(shouldShowCampaignTab(browsing, source.getSnapshot().campaigns)).toBe(false);
    expect(reduce(browsing, { type: 'select-campaign', campaignId: audit.id })).toMatchObject({ officeView: 'campaign', cursor: 2, focusedSessionId: 'authz' });
    expect(reduce(initial, { type: 'select-campaign', campaignId: audit.id })).toEqual(initial);
  });

  it('clamps seek, preserves cursor across perspectives and returns to latest', () => {
    let state = reduce(demo, {
      type: 'seek',
      cursor: -8,
      eventCount: audit.events.length,
    });
    expect(state.cursor).toBe(0);
    state = reduce(state, { type: 'select-view', view: 'evidence' });
    expect(state.cursor).toBe(0);
    expect(
      reduce(state, {
        type: 'seek',
        cursor: 99,
        eventCount: audit.events.length,
      }).cursor,
    ).toBe(6);
    expect(reduce(state, { type: 'back-to-live' }).cursor).toBeNull();
  });
});

describe('demo snapshot projection', () => {
  it('does not reveal future sessions, events or candidate verdicts during replay', () => {
    expect(projectCampaign(audit, 0)).toMatchObject({
      confirmedCandidates: [],
      candidates: [],
    });
    expect(
      projectCampaign(audit, 0).sessions.map((session) => session.id),
    ).toEqual(['lead']);
    expect(projectCampaign(audit, 0).events).toHaveLength(1);
    expect(projectCampaign(audit, 4).candidates).toHaveLength(2);
    expect(projectCampaign(audit, 4).confirmedCandidates).toHaveLength(0);
    expect(projectCampaign(audit, null).confirmedCandidates).toHaveLength(1);
  });

  it('preserves independent worker/task/observation/candidate/finding/Incident references', () => {
    const record = {
      ...audit,
      sessions: audit.sessions.map((session) => ({ ...session, ownerWorkerId: 'demo-worker-recon', taskIds: ['demo-shared-task', 'demo-second-task'] })),
      events: audit.events.map((event) => ({ ...event, taskIds: ['demo-shared-task'], observationIds: ['demo-observation'], candidateIds: ['demo-candidate-a', 'demo-candidate-b'], findingIds: ['demo-finding'], incidentIds: ['demo-incident-a', 'demo-incident-b'] })),
    };
    const projected = projectCampaign(record, null);
    expect(projected.sessions[0]?.ownerWorkerId).not.toBe(projected.sessions[0]?.id);
    expect(projected.sessions[0]?.taskIds).toEqual(projected.sessions[1]?.taskIds);
    expect(projected.events[0]).toMatchObject({ observationIds: ['demo-observation'], candidateIds: ['demo-candidate-a', 'demo-candidate-b'], incidentIds: ['demo-incident-a', 'demo-incident-b'] });
  });

  it('computes active session counts and never equates VEX with an Incident', () => {
    expect(projectCampaign(audit, null).activeSessions).toHaveLength(3);
    expect(projectCampaign(vex, null).activeSessions).toHaveLength(0);
    expect(projectCampaign(vex, null).confirmedCandidates).toEqual([]);
    expect(projectCampaign(vex, null).candidates).toEqual([]);
  });
});

describe('S3-03 candidate selection', () => {
  it('restores independent candidate focus and never navigates on projection', () => {
    const focused = reduce(demo, { type: 'focus-candidate', candidateId: 'demo-candidate-object-access' });
    const other = reduce(focused, { type: 'select-campaign', campaignId: vex.id });
    expect(other.focusedCandidateId).toBeNull();
    expect(reduce(other, { type: 'select-campaign', campaignId: audit.id }).focusedCandidateId).toBe('demo-candidate-object-access');
    expect(reduce(focused, { type: 'select-view', view: 'execution' }).focusedCandidateId).toBe(focused.focusedCandidateId);
  });

  it('shows distinct candidate counts and recorded selected-candidate verdicts', () => {
    for (const [id, verdict] of [['demo-candidate-object-access', 'confirmed'], ['demo-candidate-transition', 'disproved']]) {
      const html = renderToStaticMarkup(createElement(CampaignWorkspace, { state: { ...demo, view: 'evidence', focusedCandidateId: id ?? null }, dispatch: () => undefined, source: ready }));
      expect(html).toContain('<strong>2</strong> candidates');
      expect(html).toContain('<strong>1</strong> recorded confirmations');
      expect(html).toContain(`Recorded Arbiter: ${verdict}`);
    }
  });

  it('shows missing/future candidate focus explicitly without selecting another candidate', () => {
    const html = renderToStaticMarkup(createElement(CampaignWorkspace, { state: { ...demo, view: 'evidence', focusedCandidateId: 'demo-candidate-object-access', cursor: 2 }, dispatch: () => undefined, source: ready }));
    expect(html).toContain('Selected candidate unavailable in this snapshot');
    expect(html).not.toContain('Recorded Arbiter: confirmed');
    expect(html).not.toContain('Cross-account object access');
  });
});

describe('honest preview rendering', () => {
  it.each(['loading', 'unavailable'] as const)('does not report zero active campaigns when %s makes the count unknown', (status) => {
    const source = createDemoCampaignSource();
    source.enable();
    source.setScenario(status);
    const html = renderToStaticMarkup(createElement(CampaignSourceSimulator, { snapshot: source.getSnapshot(), controls: source, campaignId: audit.id, onExit: () => undefined }));
    expect(html).toContain('active count unavailable');
    expect(html).not.toContain('0 recorded active');
  });
  it.each(['loading', 'empty', 'unavailable'] as const)('renders %s source state in both history and detail without fallback data', (status) => {
    for (const Component of [CampaignHistory, CampaignWorkspace]) {
      const html = renderToStaticMarkup(createElement(Component, { state: demo, dispatch: () => undefined, source: { status, campaigns: [] } }));
      expect(html).not.toContain(audit.title);
      expect(html).toContain('role="status"');
      expect(html).toContain(status === 'loading' ? 'Loading campaign records' : status === 'empty' ? 'No campaign records' : 'Campaign source unavailable');
    }
  });

  it.each(['stale', 'disconnected'] as const)('labels retained %s data without claiming live updates', (status) => {
    const html = renderToStaticMarkup(createElement(CampaignWorkspace, { state: { ...demo, cursor: 1, view: 'evidence' }, dispatch: () => undefined, source: { ...ready, status } }));
    expect(html).toContain(audit.title);
    expect(html).toContain('Back to latest cached');
    expect(html).not.toContain('Back to Live');
    expect(html).not.toContain('Clean baseline → false');
  });

  it('never falls back to a different campaign when the selected ID is missing', () => {
    const html = renderToStaticMarkup(createElement(CampaignWorkspace, { state: { ...demo, campaignId: 'missing' }, dispatch: () => undefined, source: ready }));
    expect(html).toContain('Selected campaign unavailable');
    expect(html).not.toContain(audit.title);
  });

  it('supports an empty event history without invalid replay controls or evidence', () => {
    const source = createDemoCampaignSource();
    source.enable();
    source.addCampaign();
    const record = source.getSnapshot().campaigns.at(-1)!;
    const html = renderToStaticMarkup(createElement(CampaignWorkspace, { state: { ...demo, campaignId: record.id, view: 'evidence' }, dispatch: () => undefined, source: source.getSnapshot() }));
    expect(html).toContain('No recorded events yet');
    expect(html).not.toContain('type="range"');
    expect(html).not.toContain('Clean baseline → false');
    expect(reduce(demo, { type: 'seek', cursor: 0, eventCount: 0 }).cursor).toBeNull();
  });

  it('shows newer record awareness without moving a replay cursor', () => {
    const source = createDemoCampaignSource();
    source.enable();
    source.appendRecord(audit.id);
    const html = renderToStaticMarkup(createElement(CampaignWorkspace, { state: { ...demo, view: 'evidence', cursor: 2 }, dispatch: () => undefined, source: source.getSnapshot() }));
    expect(html).toContain('5 newer records');
    expect(html).not.toContain('Clean baseline → false');
  });
  it('shows an empty connected-history state until demo is explicitly enabled', () => {
    const html = renderToStaticMarkup(
      createElement(CampaignHistory, {
        state: initial,
        dispatch: () => undefined,
        source: { status: 'disconnected', campaigns: [] },
      }),
    );
    expect(html).toContain('No campaign history connected');
    expect(html).not.toContain(audit.title);
  });

  it('labels demo data, unavailable fields and isolated held-out evidence', () => {
    const html = renderToStaticMarkup(
      createElement(CampaignWorkspace, {
        state: { ...demo, view: 'evidence' },
        dispatch: () => undefined,
        source: ready,
      }),
    );
    expect(html).toContain(
      'synthetic data, no live requests or backend actions',
    );
    expect(html).toContain('Not created');
    expect(html).toContain('Not exposed');
    expect(html).toContain('Unavailable');
    expect(html).not.toContain('href="https://github.com');
  });

  it('does not display future confirmation at an earlier replay cursor', () => {
    const html = renderToStaticMarkup(
      createElement(CampaignWorkspace, {
        state: { ...demo, view: 'evidence', cursor: 2 },
        dispatch: () => undefined,
        source: ready,
      }),
    );
    expect(html).not.toContain('Clean baseline → false');
    expect(html).toContain('Replay · read-only');
    expect(html).toContain('Back to Live');
  });
});
