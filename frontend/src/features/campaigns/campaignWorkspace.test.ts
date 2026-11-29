import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { CampaignHistory, CampaignWorkspace } from './CampaignWorkspace';
import { DEMO_CAMPAIGNS } from './campaignDemo';
import {
  campaignWorkspaceReducer as reduce,
  INITIAL_CAMPAIGN_WORKSPACE as initial,
  projectCampaign,
  shouldShowCampaignTab,
} from './campaignWorkspace';

const audit = DEMO_CAMPAIGNS[0];
const vex = DEMO_CAMPAIGNS[1];
const demo = reduce(initial, { type: 'open-demo', campaignId: audit.id });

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

  it('clears replay and focus when selecting a different campaign', () => {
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
      confirmed: false,
      candidate: null,
    });
    expect(
      projectCampaign(audit, 0).sessions.map((session) => session.id),
    ).toEqual(['lead']);
    expect(projectCampaign(audit, 0).events).toHaveLength(1);
    expect(projectCampaign(audit, 4).candidate).not.toBeNull();
    expect(projectCampaign(audit, 4).confirmed).toBe(false);
    expect(projectCampaign(audit, null).confirmed).toBe(true);
  });

  it('computes active session counts and never equates VEX with an Incident', () => {
    expect(projectCampaign(audit, null).activeSessions).toHaveLength(3);
    expect(projectCampaign(vex, null).activeSessions).toHaveLength(0);
    expect(projectCampaign(vex, null).confirmed).toBe(false);
    expect(projectCampaign(vex, null).candidate).toBeNull();
  });
});

describe('honest preview rendering', () => {
  it('shows an empty connected-history state until demo is explicitly enabled', () => {
    const html = renderToStaticMarkup(
      createElement(CampaignHistory, {
        state: initial,
        dispatch: () => undefined,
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
      }),
    );
    expect(html).not.toContain('Clean baseline → false');
    expect(html).toContain('Replay · read-only');
    expect(html).toContain('Back to Live');
  });
});
