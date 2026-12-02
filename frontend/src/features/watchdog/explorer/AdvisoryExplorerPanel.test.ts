import { SAMPLE_ADVISORIES } from '@/features/watchdog/testing/advisoryFixtures';

import { SAMPLE_TARGETS } from '@/features/watchdog/testing/coverageFixtures';

import {
  matchesAdvisoryFilter,
  sortAdvisoriesBySystemImpact
} from '@/shared/api/incidentsApi';




import type { AuthSession } from '@contracts/index';

import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { AdvisoryExplorerPanel } from '@/features/watchdog/AdvisoryExplorerPanel';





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



describe('Watchdog / Signal Sources UI Components', () => {
  afterEach(() => {
    mockWorkforceState.authSession = null;
    vi.restoreAllMocks();
  });
  it('ranks and filters dual-perspective advisories and shows expanded breakdown + Open Incident', () => {
    const sorted = sortAdvisoriesBySystemImpact(SAMPLE_ADVISORIES);
    expect(sorted.map((a) => a.advisoryId)).toEqual([
      'GHSA-low-unauth-hit',
      'GHSA-med-queued',
      'GHSA-high-uncalled',
      'GHSA-crit-dev-only',
    ]);

    expect(
      SAMPLE_ADVISORIES.filter((a) => matchesAdvisoryFilter(a, 'actionable')).map(
        (a) => a.advisoryId,
      ),
    ).toEqual(['GHSA-low-unauth-hit']);
    expect(
      SAMPLE_ADVISORIES.filter((a) => matchesAdvisoryFilter(a, 'queued')).map(
        (a) => a.advisoryId,
      ),
    ).toEqual(['GHSA-med-queued']);
    expect(
      SAMPLE_ADVISORIES.filter((a) => matchesAdvisoryFilter(a, 'uncalled')).map(
        (a) => a.advisoryId,
      ),
    ).toEqual(['GHSA-high-uncalled']);
    expect(
      SAMPLE_ADVISORIES.filter((a) => matchesAdvisoryFilter(a, 'dev_only')).map(
        (a) => a.advisoryId,
      ),
    ).toEqual(['GHSA-crit-dev-only']);

    const html = renderToStaticMarkup(
      createElement(AdvisoryExplorerPanel, {
        advisories: SAMPLE_ADVISORIES,
        targets: SAMPLE_TARGETS,
        onOpenIncident: NOOP,
        initialExpandedAdvisoryId: 'GHSA-low-unauth-hit',
      }),
    );

    const lowUnauthIndex = html.indexOf('GHSA-low-unauth-hit');
    const critDevIndex = html.indexOf('GHSA-crit-dev-only');
    expect(lowUnauthIndex).toBeGreaterThan(-1);
    expect(critDevIndex).toBeGreaterThan(lowUnauthIndex);

    expect(html).toContain('CVE: LOW (3.1)');
    expect(html).toContain('System Impact: CRITICAL (89)');
    expect(html).toContain('CVE: CRITICAL (9.8)');
    expect(html).toContain('System Impact: NONE (7)');
    expect(html).toContain('Actionable (1)');
    expect(html).toContain('Queued (1)');
    expect(html).toContain('Uncalled (1)');
    expect(html).toContain('Dev / Build Only (1)');

    // Expanded details for GHSA-low-unauth-hit
    expect(html).toContain('1.4.0');
    expect(html).toContain('1.4.2');
    expect(html).toContain('Entrypoint Reachable');
    expect(html).toContain('POST /api/transfer');
    expect(html).toContain('No Auth Guard');
    expect(html).toContain('unauthenticated_entrypoint');
    expect(html).toContain('Reached from unauthenticated POST /api/transfer touching stateful handler.');
    expect(html).toContain('Open Incident');

    const targetScopedHtml = renderToStaticMarkup(
      createElement(AdvisoryExplorerPanel, {
        advisories: SAMPLE_ADVISORIES,
        targets: SAMPLE_TARGETS,
        onOpenIncident: NOOP,
        initialTargetId: 'docflow-vault-py',
      }),
    );
    expect(targetScopedHtml).toContain('GHSA-med-queued');
    expect(targetScopedHtml).not.toContain('GHSA-low-unauth-hit');
    expect(targetScopedHtml).toContain('Advisory Explorer (1 / 4)');

    const searchHtml = renderToStaticMarkup(
      createElement(AdvisoryExplorerPanel, {
        advisories: SAMPLE_ADVISORIES,
        targets: SAMPLE_TARGETS,
        onOpenIncident: NOOP,
        initialSearch: 'unauthenticated POST /api/transfer',
      }),
    );
    expect(searchHtml).toContain('GHSA-low-unauth-hit');
    expect(searchHtml).not.toContain('GHSA-crit-dev-only');
  });
});
