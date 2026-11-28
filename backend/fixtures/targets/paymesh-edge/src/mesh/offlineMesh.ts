import { timingSafeEqual } from 'node:crypto';
import { signInternalLedgerHmac } from '../middleware/edgeGuard.ts';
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

export function isOfflineMeshEnabled(): boolean {
  return (process.env.PAYMESH_OFFLINE_MESH ?? '1') === '1';
}

export async function fetch(
  input: string | URL | Request,
  init?: RequestInit,
): Promise<Response> {
  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
  const method = (init?.method ?? 'GET').toUpperCase();
  const mergedHeaders = new Headers(init?.headers);

  if (urlStr.includes('/internal/v1/wallets/') && urlStr.endsWith('/debit')) {
    const pathMatch = /(\/internal\/v1\/wallets\/[^/?#]+\/debit)/.exec(urlStr);
    const debitPath = pathMatch?.[1] ?? '/internal/v1/wallets/unknown/debit';
    if (!mergedHeaders.has('x-internal-hmac')) {
      mergedHeaders.set('x-internal-hmac', signInternalLedgerHmac(method, debitPath));
    }

    if (isOfflineMeshEnabled()) {
      const providedHmac = mergedHeaders.get('x-internal-hmac') ?? '';
      const expectedHmac = signInternalLedgerHmac(method, debitPath);
      const providedBuf = Buffer.from(providedHmac, 'utf8');
      const expectedBuf = Buffer.from(expectedHmac, 'utf8');
      if (
        providedBuf.length !== expectedBuf.length ||
        !timingSafeEqual(providedBuf, expectedBuf)
      ) {
        return buildOfflineResponse({ error: 'UNAUTHORIZED_INTERNAL_HMAC' }, 401);
      }

      const walletMatch = /\/internal\/v1\/wallets\/([^/]+)\/debit/.exec(debitPath);
      const walletId = walletMatch?.[1] ?? 'unknown';
      return buildOfflineResponse({
        ok: true,
        meshMode: 'offline_stub',
        walletId,
        debited: true,
        txId: `offline-tx-${Date.now()}`,
      });
    }

    return globalThis.fetch(input, { ...init, headers: mergedHeaders });
  }

  if (isOfflineMeshEnabled()) {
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
            description: `Standard checkout helper for ${partnerId}`,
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
