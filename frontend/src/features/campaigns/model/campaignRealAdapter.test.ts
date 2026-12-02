import { describe, expect, it, vi } from 'vitest';
import { adaptCampaignDetailToWorkspace } from './campaignRealAdapter';
import { createCampaignReplayClock } from './campaignReplayClock';
import { campaignDetailReadSchema } from './campaignReadModel';

describe('adaptCampaignDetailToWorkspace', () => {
  it('maps real campaign detail payload with agentRuns, human_hint entries, and candidates into workspace model', () => {
    const detail = campaignDetailReadSchema.parse({
      campaign: {
        id: 'camp-real-1',
        orgId: 'org-1',
        targetId: 'paymesh-edge',
        sessionId: 'sess-1',
        systemId: 'sys-paymesh',
        control: 'run',
        stoppedAgents: [],
        kind: 'audit',
        status: 'closed_confirmed',
        budgetStepsUsed: 42,
        budgetStepsMax: 200,
        createdAt: '2026-12-01T10:00:00.000Z',
        updatedAt: '2026-12-01T10:15:00.000Z',
        closedAt: '2026-12-01T10:15:00.000Z',
        playbookRuns: [
          {
            playbookId: 'pb-authz',
            playbookVersion: 1,
            status: 'done',
            cellsGenerated: 1,
            cellsRun: 1,
            cellResults: [
              {
                cellId: 'cell-1',
                outcome: 'candidate_submitted',
                agent: 'authz-prober',
                evidence: 'Cross-tenant read',
                candidateId: 'cand-1',
                recordedAt: '2026-12-01T10:05:00.000Z',
              },
            ],
          },
        ],
      },
      entries: [
        {
          id: 'e-1',
          campaignId: 'camp-real-1',
          authorAgent: 'human',
          kind: 'human_hint',
          body: 'Focus on /v1/transfers',
          relatedPlaybookId: null,
          createdAt: '2026-12-01T10:01:00.000Z',
        },
      ],
      candidates: [
        {
          id: 'cand-1',
          campaignId: 'camp-real-1',
          playbookId: 'pb-authz',
          submittedByAgent: 'authz-prober',
          title: 'IDOR on /v1/transfers',
          vulnClass: 'IDOR',
          severity: 'HIGH',
          confidence: 'standard',
          status: 'confirmed',
          rejectionReason: null,
          incidentId: 'inc-1',
          submittedAt: '2026-12-01T10:06:00.000Z',
          resolvedAt: '2026-12-01T10:10:00.000Z',
          controls: [],
        },
      ],
      agentRuns: [
        { id: 'run-lead', agent: 'red-lead', status: 'completed', finishedAt: '2026-12-01T10:15:00.000Z' },
        { id: 'run-authz', agent: 'authz-prober', status: 'completed', finishedAt: '2026-12-01T10:12:00.000Z' },
      ],
      judgeSessions: { 'cand-1': [{ session: { id: 'js-1', verdict: 'confirmed' }, citedRequests: [] }] },
    });

    const record = adaptCampaignDetailToWorkspace(detail, 'PayMesh Edge');
    expect(record.id).toBe('camp-real-1');
    expect(record.target).toBe('PayMesh Edge');
    expect(record.status).toBe('Completed');
    expect(record.sessions).toHaveLength(2);
    expect(record.sessions[0]?.role).toBe('red-lead');
    expect(record.sessions[0]?.parentId).toBeUndefined();
    expect(record.sessions[1]?.parentId).toBe('run-lead');
    expect(record.events).toHaveLength(1);
    expect(record.events[0]?.title).toBe('human hint');
  });

  it('replay clock scrubs recorded events without issuing any network writes', () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const clock = createCampaignReplayClock();
    clock.configure({ cursor: 0, eventCount: 5, eligible: true, onAdvance: () => undefined });
    clock.setVisible(true);
    clock.play();
    expect(clock.getSnapshot()).toBe(true);
    clock.pause();
    expect(clock.getSnapshot()).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
