import { afterEach, describe, expect, it, vi } from 'vitest';
import { authClient, httpClient } from '@/shared/auth/authClient';
import { incidentsApi } from '@/shared/api/incidentsApi';
import { extractAnomalyTriageRationale, shieldApi } from '@/shared/api/shieldApi';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useAppStore } from '@/store/useAppStore';
import type { HttpClient } from './httpClient';
import {
  createSecurityApi,
  securitySseEventSchema,
  type UpdateWatchdogConfigInputDto,
} from './securityApi';

function createMockHttpClient() {
  return {
    get: vi.fn(),
    post: vi.fn(),
    put: vi.fn(),
    patch: vi.fn(),
    delete: vi.fn(),
  } as unknown as HttpClient & {
    get: ReturnType<typeof vi.fn>;
    post: ReturnType<typeof vi.fn>;
    put: ReturnType<typeof vi.fn>;
    delete: ReturnType<typeof vi.fn>;
  };
}

describe('Security API Contract & App Store Hygiene', () => {
  it('validates SSE event schema and rejects unknown eventType', () => {
    const parsed = securitySseEventSchema.parse({
      id: 'evt-1',
      incidentId: 'inc-1',
      sequenceNumber: 1,
      eventType: 'CODE_GRAPH_BUILT',
      payload: { codeGraph: { targetId: 'finledger-pay' } },
      occurredAt: '2026-11-28T12:00:00.000Z',
    });
    expect(parsed.eventType).toBe('CODE_GRAPH_BUILT');

    expect(() =>
      securitySseEventSchema.parse({
        id: 'evt-bad',
        incidentId: 'inc-1',
        sequenceNumber: 2,
        eventType: 'NOT_A_REAL_EVENT',
        payload: {},
        occurredAt: '2026-11-28T12:00:00.000Z',
      }),
    ).toThrow();
  });

  it('calls live securityApi endpoints for targets, onboarding, strict watchdog config, and nullable bulletins', async () => {
    const mock = createMockHttpClient();
    const api = createSecurityApi(mock);

    mock.get.mockResolvedValueOnce({ targets: [], skillPacks: [] });
    await api.listTargets();
    expect(mock.get).toHaveBeenCalledWith('/security/targets');

    mock.post.mockResolvedValueOnce({
      target: {
        targetId: 'paymesh-ledger',
        displayName: 'PayMesh Ledger',
        language: 'node_ts',
        repoRef: 'https://github.com/acme/paymesh-ledger.git',
        baseBranch: 'main',
        defaultSkillPacks: ['owasp-deep'],
      },
      onboarding: {
        targetId: 'paymesh-ledger',
        departmentId: 'dept:paymesh-ledger',
        departmentName: 'PayMesh Ledger',
        workerCount: 8,
        graphStats: { files: 12, symbols: 40, entrypoints: 4, sinks: 5, attackPaths: 2 },
        crossServiceLinksCount: 1,
        connectedServices: ['paymesh-gateway'],
      },
    });
    await api.onboardTarget({ repoUrl: 'https://github.com/acme/paymesh-ledger.git' });
    expect(mock.post).toHaveBeenCalledWith('/security/targets/onboard', {
      repoUrl: 'https://github.com/acme/paymesh-ledger.git',
    });

    const patch: UpdateWatchdogConfigInputDto = {
      enabled: true,
      gitSyncEnabled: true,
      intervalMinutes: 60,
    };
    mock.put.mockResolvedValueOnce({ config: { orgId: 'org-1', ...patch } });
    await api.updateWatchdogConfig(patch);
    expect(mock.put).toHaveBeenCalledWith('/security/watchdog/config', patch);

    mock.post.mockResolvedValueOnce({ bulletin: null, huntRuns: [] });
    const bulRes = await api.submitWatchdogBulletin({ presetKey: 'preset-1' });
    expect(bulRes.bulletin).toBeNull();
  });

  it('clears nav intents on clearWorkspaceData and scrubs org state on signOut', async () => {
    useAppStore.getState().openCampaign({ campaignId: 'camp-1' });
    useAppStore.getState().clearWorkspaceData();
    expect(useAppStore.getState().campaignNavIntent).toBeNull();

    // Seed targets & incidents, then signOut -> must reset targets and incidents store
    useAppStore.getState().setSecurityTargets(
      [
        {
          targetId: 'finledger-pay',
          displayName: 'FinLedger Pay',
          language: 'node_ts',
          repoRef: 'fixtures/finledger-pay',
          baseBranch: 'main',
          defaultSkillPacks: [],
        },
      ],
      [],
    );
    useIncidentsStore.setState({
      selectedIncidentId: 'inc-secret-1',
    });

    const signOutSpy = vi.spyOn(authClient, 'signOut').mockResolvedValueOnce(undefined);
    await useAppStore.getState().signOut();
    signOutSpy.mockRestore();

    expect(useAppStore.getState().security.targets).toEqual([]);
    expect(useIncidentsStore.getState().selectedIncidentId).toBeNull();
    expect(useIncidentsStore.getState().incidents).toEqual([]);
    expect(useIncidentsStore.getState().byId).toEqual({});
  });
});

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

  it('parses legacy & enriched advisories and executes 1-click advisory lookup', async () => {
    const getSpy = vi.spyOn(httpClient, 'get').mockResolvedValueOnce({
      advisories: [
        {
          id: 'adv-legacy',
          advisoryId: 'GHSA-old-1111',
          ecosystem: 'npm',
          packageName: 'minimist',
          severity: 'HIGH',
          receivedAt: '2026-11-28T10:00:00.000Z',
        },
        {
          id: 'adv-enriched',
          advisoryId: 'GHSA-jf85-cpcp-j695',
          ecosystem: 'npm',
          packageName: 'lodash',
          severity: 'CRITICAL',
          receivedAt: '2026-11-28T12:00:00.000Z',
          summary: 'Prototype Pollution in lodash',
          fixedVersions: ['4.17.12'],
          cvss: 9.8,
          maxSystemImpactLevel: 'CRITICAL',
          maxSystemImpactScore: 89,
          assessments: [
            {
              targetId: 'finledger-pay',
              packageName: 'lodash',
              resolvedVersion: '4.17.11',
              dependencyScope: 'prod',
              reachabilityTier: 'entrypoint_reachable',
              systemImpactLevel: 'CRITICAL',
              systemImpactScore: 89,
              disposition: 'incident_opened',
              incidentId: 'inc-99',
              matchedEntrypoints: ['POST /api/transfer'],
              hasAuthGuard: false,
              structuralSignals: ['unauthenticated_entrypoint', 'state_mutation_or_contention'],
              rationale: 'Unauthenticated route POST /api/transfer reaches lodash.',
            },
          ],
        },
      ],
    });

    const list = await incidentsApi.listAdvisories();
    expect(getSpy).toHaveBeenCalledWith('/security/advisories');
    expect(list).toHaveLength(2);
    expect(list[0]?.assessments).toBeUndefined();
    expect(list[1]?.maxSystemImpactScore).toBe(89);
    expect(list[1]?.assessments?.[0]?.incidentId).toBe('inc-99');

    const postSpy = vi.spyOn(httpClient, 'post').mockResolvedValueOnce({
      advisory: list[1],
      createdNew: false,
      results: [
        {
          targetId: 'finledger-pay',
          outcome: 'campaign_started',
          resolvedVersion: '4.17.11',
        },
      ],
    });
    const lookup = await incidentsApi.lookupAdvisory('GHSA-jf85-cpcp-j695', ['finledger-pay']);
    expect(postSpy).toHaveBeenCalledWith('/security/advisories/lookup', {
      advisoryId: 'GHSA-jf85-cpcp-j695',
      targetIds: ['finledger-pay'],
    });
    expect(lookup.results[0]?.outcome).toBe('campaign_started');
  });

  it('calls retriageAnomaly and extracts triage rationale safely', async () => {
    const postSpy = vi.spyOn(httpClient, 'post').mockResolvedValueOnce({
      outcome: 'triaged',
      incidentId: null,
      cluster: {
        id: 'cl-1',
        orgId: 'org-1',
        targetId: 'finledger-pay',
        clusterKey: 'key-1',
        kind: 'concurrency_race_burst',
        path: '/api/transfer',
        status: 'triaged',
        eventCount: 14,
        triageLabel: 'suspicious',
        lastTriagedAt: '2026-11-28T15:00:00.000Z',
        incidentId: null,
        firstSeenAt: '2026-11-28T14:55:00.000Z',
        lastSeenAt: '2026-11-28T15:00:00.000Z',
        evidence: { raceBurstCount: 8 },
        triage: { rationale: 'Concurrent write burst observed across 8 requests.' },
      },
    });

    const res = await shieldApi.retriageAnomaly('cl-1');
    expect(postSpy).toHaveBeenCalledWith('/security/monitoring/anomalies/cl-1/retriage', {});
    expect(res.outcome).toBe('triaged');
    expect(extractAnomalyTriageRationale(res.cluster.triage)).toBe(
      'Concurrent write burst observed across 8 requests.',
    );
    expect(extractAnomalyTriageRationale({ summary: 'Fallback summary text' })).toBe(
      'Fallback summary text',
    );
    expect(extractAnomalyTriageRationale(null)).toBeNull();
  });
});
