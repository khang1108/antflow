import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSecurityApi } from './securityApi';
import { createMockHttpClient } from './testing/mockHttpClient';

describe('Contextual Watchdog v2 REST Contracts', () => {
afterEach(() => {
    vi.restoreAllMocks();
  });

it('supports target-scoped pollWatchdog, history, coverage, and runtime demoEnabled', async () => {
    const mock = createMockHttpClient();
    const api = createSecurityApi(mock);

    mock.post.mockResolvedValueOnce({
      tick: {
        packagesQueried: 12,
        advisoriesFetched: 3,
        incidentsOpened: 1,
        skippedKnown: 1,
        truncated: false,
        queuedCount: 1,
        filteredCount: 1,
      },
    });
    const fullPoll = await api.pollWatchdog();
    expect(mock.post).toHaveBeenCalledWith('/security/watchdog/poll', {});
    expect(fullPoll.tick.queuedCount).toBe(1);

    mock.post.mockResolvedValueOnce({
      tick: {
        packagesQueried: 5,
        advisoriesFetched: 1,
        incidentsOpened: 1,
        skippedKnown: 0,
        truncated: false,
      },
    });
    await api.pollWatchdog(['finledger-pay']);
    expect(mock.post).toHaveBeenCalledWith('/security/watchdog/poll', {
      targetIds: ['finledger-pay'],
    });

    mock.get.mockResolvedValueOnce({
      pollRuns: [
        {
          id: 'run-1',
          trigger: 'manual',
          targetIds: ['finledger-pay'],
          packagesQueried: 5,
          advisoriesFetched: 2,
          actionableFound: 1,
          incidentsOpened: 1,
          queuedCount: 0,
          filteredDevOrUncalled: 1,
          skippedKnown: 0,
          truncated: false,
          completedAt: '2026-11-28T15:00:00.000Z',
        },
      ],
    });
    const hist = await api.getWatchdogHistory(15);
    expect(mock.get).toHaveBeenCalledWith('/security/watchdog/history?limit=15');
    expect(hist.pollRuns).toHaveLength(1);

    mock.get.mockResolvedValueOnce({
      targets: [
        {
          targetId: 'finledger-pay',
          displayName: 'FinLedger Pay',
          language: 'node_ts',
          lockfiles: [
            {
              path: 'package-lock.json',
              ecosystem: 'npm',
              readable: true,
              prodPackages: 42,
              devPackages: 18,
            },
          ],
          healthy: true,
        },
      ],
      totals: {
        targetsCount: 1,
        healthyTargetsCount: 1,
        prodPackagesCount: 42,
        devPackagesCount: 18,
        queuedAssessmentsCount: 0,
      },
    });
    const cov = await api.getWatchdogCoverage();
    expect(mock.get).toHaveBeenCalledWith('/security/watchdog/coverage');
    expect(cov.totals.prodPackagesCount).toBe(42);

    mock.get.mockResolvedValueOnce({
      watchdog: { enabled: true, intervalMs: 900_000, inFlight: false, lastTick: null },
      anomaly: { enabled: true, windowSeconds: 120 },
      auditScheduler: { enabled: true, scheduledHour: 2 },
      gateway: { port: 4330, listening: true, servingTargetsCount: 1 },
      sandbox: { enabled: true },
      notifications: { inApp: true, slackConfigured: false },
    });
    const runtime = await api.getRuntimeStatus();
    expect(runtime.notifications.inApp).toBe(true);
  });
});
