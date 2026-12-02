import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { GatewayTrafficChart } from './GatewayTrafficChart';
import { HeroKpiStrip } from './HeroKpiStrip';
import { OverviewPage } from './OverviewPage';
import { PriorityActionQueue } from './PriorityActionQueue';

import { makeSampleDashboard } from './testing/sampleDashboard';

describe('Overview concise presentation (#34)', () => {
  it('keeps KPI names and measured values without internal metric codes', () => {
    const sample = makeSampleDashboard();
    const html = renderToStaticMarkup(createElement(HeroKpiStrip, { kpis: sample.kpis }));
    for (const label of ['Exposure Window', 'Gateway Defense', 'Patch Verification', 'Agent Spend']) {
      expect(html).toContain(label);
    }
    for (const value of ['12s', '98.3%', '80%', '$0.42']) {
      expect(html).toContain(value);
    }
    expect(html).not.toMatch(/\bM[1-8]\b/);
  });

  it('shortens chart copy while retaining the legend and time filter', () => {
    const sample = makeSampleDashboard();
    const html = renderToStaticMarkup(createElement(GatewayTrafficChart, {
      ...sample.trafficSeries,
      window: '24h',
      onWindowChange: () => undefined,
      onNavigate: () => undefined,
      onOpenIncident: () => undefined,
    }));
    expect(html).toContain('Security Traffic</h2>');
    expect(html).toContain('Requests and attacks over time.');
    expect(html).not.toContain('Legitimate flow, blocked threats, and defense milestones over time');
    for (const label of ['Legit Traffic', 'Blocked Attacks', 'Passed Attacks', 'Chart time window']) {
      expect(html).toContain(label);
    }
    expect(html).toContain('Containment armed');
  });

  it.each([0, 1, 2])('renders the queue without an insight card for %i items needing review', (count) => {
    const sample = makeSampleDashboard();
    const dashboard = makeSampleDashboard({
      alerts: {
        pendingApprovalsCount: count,
        pendingContainmentCount: 0,
        expiringContainmentCount: 0,
        escalatedIncidentsCount: 0,
        activeRolloutsCount: 0,
      },
      recentOperations: [],
      activeDefenses: {
        containmentShields: [],
        recentRollouts: [],
        openAnomalyClusters: [],
        pendingApprovals: Array.from({ length: count }, (_, index) => ({
          ...sample.activeDefenses.pendingApprovals[0]!,
          id: `approval-${index}`,
        })),
      },
    });
    const html = renderToStaticMarkup(createElement(PriorityActionQueue, {
      dashboard,
      onNavigate: () => undefined,
      onOpenIncident: () => undefined,
    }));
    expect(html).not.toContain('Defense Status');
    expect(html).not.toContain('No pending reviews.');
    if (count === 0) expect(html).toContain('No pending incidents, or approvals');
    expect(html).not.toContain('Defense Posture Insights');
    expect(html).not.toContain('policy bounds');
    if (count > 0) expect(html).toContain('Draft PR approval');
  });

  it('does not claim reviews are clear before telemetry arrives', () => {
    const html = renderToStaticMarkup(createElement(PriorityActionQueue, {
      dashboard: null,
      onNavigate: () => undefined,
      onOpenIncident: () => undefined,
    }));
    expect(html).toContain('Awaiting telemetry.');
    expect(html).not.toContain('No pending reviews.');
  });

  it('removes the live badge but retains refresh and telemetry filters', () => {
    const html = renderToStaticMarkup(createElement(OverviewPage));
    expect(html).not.toContain('Live · 5s');
    expect(html).toContain('aria-label="Refresh telemetry"');
    expect(html).toContain('aria-label="Filter telemetry by target"');
    expect(html).toContain('Telemetry command sections');
  });
});
