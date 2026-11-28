import { describe, expect, it, vi } from 'vitest';
import { authClient } from '@/shared/auth/authClient';
import { workersApi } from '@/shared/api/workersApi';
import { useIncidentsStore } from '@/store/useIncidentsStore';
import { useWorkforceStore } from '@/store/useWorkforceStore';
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

describe('Security API Contract & Workforce Store Hygiene', () => {
  it('validates SSE event schema and rejects unknown eventType', () => {
    const parsed = securitySseEventSchema.parse({
      id: 'evt-1',
      sessionId: 'sess-1',
      sequenceNumber: 1,
      eventType: 'CODE_GRAPH_BUILT',
      payload: { codeGraph: { targetId: 'finledger-pay' } },
      occurredAt: '2026-11-28T12:00:00.000Z',
    });
    expect(parsed.eventType).toBe('CODE_GRAPH_BUILT');

    expect(() =>
      securitySseEventSchema.parse({
        id: 'evt-bad',
        sessionId: 'sess-1',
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

  it('re-syncs backend workers on clearWorkspaceData and scrubs org state on signOut', async () => {
    const listWorkersSpy = vi.spyOn(workersApi, 'listWorkers').mockResolvedValueOnce({
      workers: [
        {
          id: 'w-red',
          orgId: 'org-local',
          displayName: 'Rex',
          roleTitle: 'Red Team Operator',
          department: 'Offensive Security',
          accountableHumanId: 'human-owner',
          lifecycleState: 'active',
          activeJdVersionId: 'jd-1',
          runtimeBindingRef: 'strong',
          accentColor: 'pink',
          summary: 'Proves exploits in sandbox',
          version: 1,
          createdBy: 'system',
          updatedBy: 'system',
          createdAt: '2026-11-28T00:00:00.000Z',
          updatedAt: '2026-11-28T00:00:00.000Z',
        },
      ],
    });
    const listPrincipalsSpy = vi.spyOn(workersApi, 'listPrincipals').mockResolvedValueOnce({
      principals: [
        {
          id: 'human-owner',
          displayName: 'Workspace Owner',
          email: 'owner@local',
          roles: ['org_admin'],
        },
      ],
    });

    useWorkforceStore.getState().clearWorkspaceData();
    await vi.waitFor(() => {
      expect(useWorkforceStore.getState().workers).toHaveLength(1);
    });
    expect(useWorkforceStore.getState().workers[0]?.name).toBe('Rex');

    listWorkersSpy.mockRestore();
    listPrincipalsSpy.mockRestore();

    // Seed targets & incidents, then signOut -> must reset targets, workers, and incidents store
    useWorkforceStore.getState().setSecurityTargets(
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
    await useWorkforceStore.getState().signOut();
    signOutSpy.mockRestore();

    expect(useWorkforceStore.getState().workers).toEqual([]);
    expect(useWorkforceStore.getState().security.targets).toEqual([]);
    expect(useIncidentsStore.getState().selectedIncidentId).toBeNull();
    expect(useIncidentsStore.getState().incidents).toEqual([]);
    expect(useIncidentsStore.getState().byId).toEqual({});
  });
});
