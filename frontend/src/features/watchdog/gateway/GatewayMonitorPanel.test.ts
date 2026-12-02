
import { SAMPLE_TARGETS } from '@/features/watchdog/testing/coverageFixtures';




import type { AnomalyClusterDto } from '@/shared/api/shieldApi';

import type { AuthSession } from '@contracts/index';

import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';

import { afterEach, describe, expect, it, vi } from 'vitest';




import { GatewayMonitorPanel } from '@/features/watchdog/GatewayMonitorPanel';


const NOOP = () => undefined;

const mockWorkforceState = vi.hoisted(() => ({
  authSession: null as AuthSession | null,
  security: { targets: [], skillPacks: [] },
  setSecurityTargets: () => undefined,
  setRoute: () => undefined,
  showToast: () => undefined,
}));

vi.mock('@/store/useAppStore', () => ({
  useAppStore: (selector?: (state: typeof mockWorkforceState) => unknown) =>
    selector ? selector(mockWorkforceState) : mockWorkforceState,
}));

function setAdminRole(isAdmin: boolean) {
  const session: AuthSession = {
    sessionId: 'sess-1',
    organization: {
      id: 'org-1',
      name: 'Test Org',
      slug: 'test-org',
      createdAt: '2026-11-28T00:00:00.000Z',
    },
    principal: {
      id: 'user-1',
      orgId: 'org-1',
      displayName: 'Operator',
      email: 'ops@example.test',
      initials: 'OP',
      roles: isAdmin ? ['org_admin'] : ['viewer'],
      authSource: 'local_session',
    },
  };
  mockWorkforceState.authSession = session;
}

describe('Watchdog / Signal Sources UI Components', () => {
  afterEach(() => {
    mockWorkforceState.authSession = null;
    vi.restoreAllMocks();
  });
  it('renders AI triage rationale and gates Re-triage by org_admin', () => {
    const clusters: AnomalyClusterDto[] = [
      {
        id: 'cl-1',
        orgId: 'org-1',
        targetId: 'finledger-pay',
        clusterKey: 'race-1',
        kind: 'concurrency_race_burst',
        path: '/api/transfer',
        status: 'incident_opened',
        eventCount: 12,
        triageLabel: 'likely_attack',
        lastTriagedAt: '2026-11-28T15:00:00.000Z',
        incidentId: 'inc-race-1',
        firstSeenAt: '2026-11-28T14:55:00.000Z',
        lastSeenAt: '2026-11-28T15:00:00.000Z',
        evidence: { raceBurstCount: 8, unprotectedWriteInGraph: true },
        triage: {
          cweId: 'CWE-362',
          rationale: 'Eight concurrent POST /api/transfer requests raced an unprotected balance check.',
        },
      },
      {
        id: 'cl-2',
        orgId: 'org-1',
        targetId: 'finledger-pay',
        clusterKey: 'drift-2',
        kind: 'schema_payload_drift',
        path: '/api/profile',
        status: 'triaged',
        eventCount: 4,
        triageLabel: 'suspicious',
        lastTriagedAt: '2026-11-28T15:02:00.000Z',
        incidentId: null,
        firstSeenAt: '2026-11-28T15:01:00.000Z',
        lastSeenAt: '2026-11-28T15:02:00.000Z',
        evidence: { driftFields: ['role'] },
        triage: {
          summary: 'Extra privilege field "role" sent on profile update.',
        },
      },
    ];

    setAdminRole(false);
    const nonAdminHtml = renderToStaticMarkup(
      createElement(GatewayMonitorPanel, {
        onOpenIncident: NOOP,
        initialTargets: SAMPLE_TARGETS,
        initialTargetId: 'finledger-pay',
        initialAnomalies: clusters,
      }),
    );

    expect(nonAdminHtml).toContain(
      'Eight concurrent POST /api/transfer requests raced an unprotected balance check.',
    );
    expect(nonAdminHtml).toContain('Extra privilege field &quot;role&quot; sent on profile update.');
    expect(nonAdminHtml).toContain('CWE-362');
    expect(nonAdminHtml).toContain('Re-triage');
    expect(nonAdminHtml).toContain('title="org_admin required"');

    setAdminRole(true);
    const adminHtml = renderToStaticMarkup(
      createElement(GatewayMonitorPanel, {
        onOpenIncident: NOOP,
        initialTargets: SAMPLE_TARGETS,
        initialTargetId: 'finledger-pay',
        initialAnomalies: clusters,
      }),
    );
    expect(adminHtml).toContain('title="Re-run AI triage on this anomaly cluster"');
  });
});
