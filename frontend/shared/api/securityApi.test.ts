import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  securitySseEventSchema,
  subscribeSecuritySessionEvents,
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

  it('sends Authorization Bearer header in subscribeSecuritySessionEvents, parses chunked SSE, and stops on 401', async () => {
    const encoder = new TextEncoder();
    const evt: SecuritySseEventDto = {
      id: 'e1',
      sessionId: 'sess_sse',
      sequenceNumber: 3,
      eventType: 'AUDIT_STARTED',
      payload: {},
      occurredAt: '2026-11-21T12:00:00.000Z',
    };
    const sseText = `data: ${JSON.stringify(evt)}\n\n`;
    const half = Math.floor(sseText.length / 2);

    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(sseText.slice(0, half)));
        controller.enqueue(encoder.encode(sseText.slice(half)));
        controller.close();
      },
    });

    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(stream, {
          status: 200,
          headers: { 'content-type': 'text/event-stream' },
        }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 401 }));

    const received: SecuritySseEventDto[] = [];
    const statuses: string[] = [];

    const unsubscribe = subscribeSecuritySessionEvents('sess_sse', {
      baseUrl: '/api/v1',
      initialCursor: 0,
      reconnectDelayMs: 5,
      getToken: () => 'tok_bearer_123',
      fetchImpl: fetchMock,
      onEvent: (e) => received.push(e),
      onStatusChange: (s) => statuses.push(s),
    });

    await vi.waitFor(() => {
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    const [firstUrl, firstInit] = fetchMock.mock.calls[0]!;
    expect(firstUrl).toBe('/api/v1/security/sessions/sess_sse/events?cursor=0');
    expect((firstInit?.headers as Record<string, string>).Authorization).toBe(
      'Bearer tok_bearer_123',
    );
    expect(received).toHaveLength(1);
    expect(received[0]?.sequenceNumber).toBe(3);

    const [secondUrl] = fetchMock.mock.calls[1]!;
    expect(secondUrl).toBe('/api/v1/security/sessions/sess_sse/events?cursor=3');
    expect(statuses[statuses.length - 1]).toBe('closed');
    unsubscribe();
  });
});
