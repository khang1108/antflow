
import { SAMPLE_CONFIG, SAMPLE_COVERAGE, SAMPLE_HISTORY, SAMPLE_RUNTIME } from '@/features/watchdog/testing/coverageFixtures';





import type { AuthSession } from '@contracts/index';

import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';

import { afterEach, describe, expect, it, vi } from 'vitest';





import { WatchdogCoverageStrip } from '@/features/watchdog/WatchdogCoverageStrip';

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
  it('renders WatchdogCoverageStrip 3-stream banner, lockfile warnings, scan actions, and poll history', () => {
    const html = renderToStaticMarkup(
      createElement(WatchdogCoverageStrip, {
        coverage: SAMPLE_COVERAGE,
        history: SAMPLE_HISTORY,
        runtimeStatus: SAMPLE_RUNTIME,
        watchdogConfig: SAMPLE_CONFIG,
        scheduledTargetsCount: 1,
        isOrgAdmin: true,
        onScanTarget: NOOP,
        initialHistoryOpen: true,
      }),
    );

    expect(html).toContain('Dual-Radar Watchdog');
    expect(html).toContain('Scheduled Code Audits');
    expect(html).toContain('Runtime Shield');
    expect(html).not.toContain('1/2 targets healthy');
    expect(html).not.toContain('34 prod pkg(s)');
    expect(html).not.toContain('19 dev-only pkg(s)');
    expect(html).not.toContain('2 queued by impact');
    expect(html).toContain('Lockfile coverage warning');
    expect(html).toContain('ENOENT: uv.lock missing');
    expect(html).toContain('Scan Target');
    expect(html).toContain('Recent OSV Poll Runs');
    expect(html).toContain('truncated');
    expect(html).toContain('2 actionable');
  });
});
