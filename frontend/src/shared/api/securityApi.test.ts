import { beforeEach, describe, expect, it } from 'vitest';
import {
  securitySseEventSchema,
  type SecuritySseEventDto,
} from './securityApi';
import { useWorkforceStore } from '../../store/useWorkforceStore';

describe('U01 — Security API Contract & SSE Store Ingestion', () => {
  beforeEach(() => {
    useWorkforceStore.getState().resetSecuritySessionState();
  });

  it('validates SSE event schema and rejects unknown eventType', () => {
    const parsed = securitySseEventSchema.parse({
      id: 'evt-1',
      sessionId: 'sess-1',
      sequenceNumber: 1,
      eventType: 'CODE_GRAPH_BUILT',
      payload: { codeGraph: { targetId: 'finledger-pay' } },
      occurredAt: '2026-11-21T12:00:00.000Z',
    });
    expect(parsed.eventType).toBe('CODE_GRAPH_BUILT');

    expect(() =>
      securitySseEventSchema.parse({
        id: 'evt-bad',
        sessionId: 'sess-1',
        sequenceNumber: 2,
        eventType: 'NOT_A_REAL_EVENT',
        payload: {},
        occurredAt: '2026-11-21T12:00:00.000Z',
      }),
    ).toThrow();
  });

  it('ingests mock SSE events into useWorkforceStore and deduplicates cursor replays', () => {
    const store = useWorkforceStore.getState();

    const events: SecuritySseEventDto[] = [
      {
        id: 'e1',
        sessionId: 'sess_demo_01',
        sequenceNumber: 1,
        eventType: 'AUDIT_STARTED',
        payload: {},
        occurredAt: '2026-11-21T12:00:00.000Z',
      },
      {
        id: 'e2',
        sessionId: 'sess_demo_01',
        sequenceNumber: 2,
        eventType: 'CODE_GRAPH_BUILT',
        payload: {
          codeGraph: {
            targetId: 'finledger-pay',
            stats: {
              files: 18,
              symbols: 74,
              entrypoints: 7,
              sinks: 9,
              attackPaths: 5,
            },
            godNodes: [{ id: 'transfer', label: 'transfer()', edges: 9 }],
            attackPaths: [
              {
                entrypoint: 'POST /settlements/:txId/refund',
                sink: 'SINK_LEDGER_WRITE',
                guards: ['requireAuth'],
                sharedStateWith: ['POST /wallets/:id/withdraw'],
                filesInPath: ['src/app.ts', 'src/routes/settlement.ts'],
              },
            ],
          },
        },
        occurredAt: '2026-11-21T12:00:01.000Z',
      },
      {
        id: 'e3',
        sessionId: 'sess_demo_01',
        sequenceNumber: 3,
        eventType: 'NODE_STARTED',
        workerId: 'worker-recon',
        payload: { nodeId: 'node-recon' },
        occurredAt: '2026-11-21T12:00:02.000Z',
      },
      {
        id: 'e4',
        sessionId: 'sess_demo_01',
        sequenceNumber: 4,
        eventType: 'NODE_COMPLETED',
        workerId: 'worker-recon',
        payload: { nodeId: 'node-recon' },
        occurredAt: '2026-11-21T12:00:03.000Z',
      },
      {
        id: 'e5',
        sessionId: 'sess_demo_01',
        sequenceNumber: 5,
        eventType: 'APPROVAL_REQUIRED',
        payload: {
          approval: {
            id: 'appr_v1_001',
            findingId: 'V1-FL',
            findingTitle: 'Cross-Endpoint Saga Race (CWE-362)',
            branchName: 'antflow/fix-demo01-v1-fl',
            sessionId: 'sess_demo_01',
            status: 'pending',
            actionFingerprint: 'e'.repeat(64),
            prMode: 'github_sandbox_draft_pr',
          },
        },
        occurredAt: '2026-11-21T12:00:04.000Z',
      },
      {
        id: 'e6',
        sessionId: 'sess_demo_01',
        sequenceNumber: 6,
        eventType: 'DRAFT_PR_CREATED',
        payload: {
          approvalId: 'appr_v1_001',
          prUrl: 'https://github.com/acme/sandbox/pull/42',
          prNumber: 42,
        },
        occurredAt: '2026-11-21T12:00:05.000Z',
      },
    ];

    for (const evt of events) {
      store.ingestSecurityEvent(evt);
    }
    // Replay event #2 — should be ignored
    store.ingestSecurityEvent(events[1]!);

    const sec = useWorkforceStore.getState().security;
    expect(sec.activeSessionId).toBe('sess_demo_01');
    expect(sec.lastEventCursor).toBe(6);
    expect(sec.events).toHaveLength(6);
    expect(sec.codeGraph?.targetId).toBe('finledger-pay');
    expect(sec.dagNodeStatuses['node-recon']).toBe('completed');
    expect(sec.findingApprovals).toHaveLength(1);
    expect(sec.findingApprovals[0]?.status).toBe('consumed');
    expect(sec.findingApprovals[0]?.prNumber).toBe(42);
  });

  it('clears previous session artifacts when a new sessionId arrives and applies approval decision without bumping cursor', () => {
    const store = useWorkforceStore.getState();

    store.ingestSecurityEvent({
      id: 's1-e1',
      sessionId: 'sess_1',
      sequenceNumber: 1,
      eventType: 'APPROVAL_REQUIRED',
      payload: {
        approval: {
          id: 'appr_1',
          findingId: 'V1-FL',
          findingTitle: 'Saga Race',
          branchName: 'antflow/fix-1-v1',
          sessionId: 'sess_1',
          status: 'pending',
          actionFingerprint: 'a'.repeat(64),
          prMode: 'github_sandbox_draft_pr',
        },
      },
      occurredAt: '2026-11-21T12:00:00.000Z',
    });

    store.applyApprovalDecisionResult({
      approvalId: 'appr_1',
      findingId: 'V1-FL',
      status: 'consumed',
      prMode: 'github_sandbox_draft_pr',
      prUrl: 'https://github.com/acme/sandbox/pull/7',
      prNumber: 7,
    });

    let sec = useWorkforceStore.getState().security;
    expect(sec.lastEventCursor).toBe(1);
    expect(sec.findingApprovals[0]?.status).toBe('consumed');
    expect(sec.findingApprovals[0]?.prNumber).toBe(7);

    store.ingestSecurityEvent({
      id: 's2-e1',
      sessionId: 'sess_2',
      sequenceNumber: 1,
      eventType: 'AUDIT_STARTED',
      payload: {},
      occurredAt: '2026-11-21T12:01:00.000Z',
    });

    sec = useWorkforceStore.getState().security;
    expect(sec.activeSessionId).toBe('sess_2');
    expect(sec.findingApprovals).toHaveLength(0);
    expect(sec.events).toHaveLength(1);
    expect(sec.sessionStatus).toBe('running');
  });
});
