import { describe, expect, it, vi } from 'vitest';
import { authClient } from '@/shared/auth/authClient';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useAppStore } from '@/store/useAppStore';
import { createSecurityApi, securitySseEventSchema, type UpdateWatchdogConfigInputDto } from './securityApi';
import { createMockHttpClient } from './testing/mockHttpClient';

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
