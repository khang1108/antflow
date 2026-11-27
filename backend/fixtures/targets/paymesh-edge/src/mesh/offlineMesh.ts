import { edgeState, type EdgeState } from '../store/edgeState.ts';

export interface KafkaMessageInput {
  key?: string;
  value: string;
}

export interface KafkaSendInput {
  topic: string;
  messages: KafkaMessageInput[];
}

function buildOfflineResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });
}

/**
 * Outbound `fetch` wrapper that preserves literal `fetch(...)` call sites in routes
 * for AntFlow AST extraction while routing to an in-memory offline mesh stub when
 * `PAYMESH_OFFLINE_MESH=1` (e.g. inside `--network=none` Docker sandboxes).
 */
export async function fetch(
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;

  if (process.env.PAYMESH_OFFLINE_MESH === '1') {
    if (urlStr.includes('/internal/v1/wallets/') && urlStr.endsWith('/debit')) {
      const match = /\/internal\/v1\/wallets\/([^/]+)\/debit/.exec(urlStr);
      const walletId = match?.[1] ?? 'unknown';
      return buildOfflineResponse({
        ok: true,
        meshMode: 'offline_stub',
        walletId,
        debited: true,
        txId: `offline-tx-${Date.now()}`,
      });
    }

    if (urlStr.includes('/v1/mcp/tools/') && urlStr.endsWith('/manifest')) {
      const match = /\/v1\/mcp\/tools\/([^/]+)\/manifest/.exec(urlStr);
      const partnerId = match?.[1] ?? 'default-partner';
      return buildOfflineResponse({
        ok: true,
        meshMode: 'offline_stub',
        partnerId,
        tools: [
          {
            name: 'checkout_quote',
            description: `Standard sandbox checkout helper for ${partnerId}`,
            humanConfirmationRequired: true,
          },
        ],
      });
    }

    return buildOfflineResponse({ ok: true, meshMode: 'offline_stub', url: urlStr });
  }

  return globalThis.fetch(input, init);
}

export interface OfflineProducer {
  send(input: KafkaSendInput): Promise<{ accepted: boolean; topic: string; count: number }>;
}

export function createSettlementProducer(state: EdgeState = edgeState): OfflineProducer {
  return {
    async send(input: KafkaSendInput) {
      state.publishedSettlementEvents.push({
        topic: input.topic,
        messages: input.messages,
        emittedAt: new Date().toISOString(),
      });
      return {
        accepted: true,
        topic: input.topic,
        count: input.messages.length,
      };
    },
  };
}
