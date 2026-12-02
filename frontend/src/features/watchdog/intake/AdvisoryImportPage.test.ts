import { SAMPLE_ADVISORIES } from '@/features/watchdog/testing/advisoryFixtures';

import { SAMPLE_CONFIG, SAMPLE_COVERAGE, SAMPLE_HISTORY, SAMPLE_RUNTIME, SAMPLE_TARGETS } from '@/features/watchdog/testing/coverageFixtures';





import type { AuthSession } from '@contracts/index';

import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';

import { afterEach, describe, expect, it, vi } from 'vitest';


import { AdvisoryImportPage } from '@/features/watchdog/AdvisoryImportPage';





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
  it('renders 1-click CVE lookup, clickable target pills, collapsible raw JSON, ', () => {
    setAdminRole(true);

    const collapsedHtml = renderToStaticMarkup(
      createElement(AdvisoryImportPage, {
        initialCoverage: SAMPLE_COVERAGE,
        initialHistory: SAMPLE_HISTORY,
        initialTargets: SAMPLE_TARGETS,
        initialAdvisories: SAMPLE_ADVISORIES,
        initialRuntimeStatus: SAMPLE_RUNTIME,
        initialWatchdogConfig: SAMPLE_CONFIG,
        initialSelectedTargetIds: ['finledger-pay'],
        initialLookupAdvisoryId: 'GHSA-jf85-cpcp-j695',
      }),
    );

    expect(collapsedHtml).toContain('OSV &amp; CVE Lookup');
    expect(collapsedHtml).toContain('Threat Pattern Hunting');
    expect(collapsedHtml).toContain('1-Click CVE / GHSA ID Lookup');
    expect(collapsedHtml).toContain('value="GHSA-jf85-cpcp-j695"');
    expect(collapsedHtml).toContain('1 target(s) selected');
    expect(collapsedHtml).toContain('All targets');
    expect(collapsedHtml).toContain('finledger-pay');
    expect(collapsedHtml).toContain('Advanced: Paste Raw OSV JSON');
    expect(collapsedHtml).not.toContain('data-testid="raw-osv-disclosure-form"');

    const expandedRawHtml = renderToStaticMarkup(
      createElement(AdvisoryImportPage, {
        initialTargets: SAMPLE_TARGETS,
        initialRawDisclosureOpen: true,
        initialRuntimeStatus: SAMPLE_RUNTIME,
      }),
    );
    expect(expandedRawHtml).toContain('data-testid="raw-osv-disclosure-form"');
  });
});
