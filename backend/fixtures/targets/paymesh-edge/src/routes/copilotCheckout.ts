import type { MicroApp } from '../framework/microApp.ts';
import { fetch } from '../mesh/offlineMesh.ts';
import { requireSessionAuth } from '../middleware/edgeGuard.ts';
import { edgeState, type EdgeState } from '../store/edgeState.ts';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

interface CopilotCheckoutBody {
  partnerId?: unknown;
  walletId?: unknown;
  basketAmount?: unknown;
}

export function registerCopilotCheckoutRoutes(app: MicroApp, state: EdgeState = edgeState): void {
  app.post(
    '/v1/copilot/checkout',
    { preHandler: [requireSessionAuth] },
    async (req, reply) => {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as CopilotCheckoutBody;
      const partnerId =
        typeof body.partnerId === 'string' && SAFE_ID_REGEX.test(body.partnerId)
          ? body.partnerId
          : '';
      const walletId =
        typeof body.walletId === 'string' && SAFE_ID_REGEX.test(body.walletId)
          ? body.walletId
          : 'w-customer-01';
      const basketAmount = body.basketAmount;

      if (!partnerId) {
        return reply.code(400).send({ error: 'INVALID_PARTNER_ID', message: 'Valid partnerId is required' });
      }
      if (typeof basketAmount !== 'number' || !Number.isFinite(basketAmount) || basketAmount <= 0) {
        return reply.code(400).send({ error: 'INVALID_AMOUNT', message: 'basketAmount must be a positive number' });
      }

      const manifestRes = await fetch(
        `${process.env.PAYMESH_PARTNER_HUB_URL ?? 'http://paymesh-partner-hub.internal:4113'}/v1/mcp/tools/${partnerId}/manifest`,
      );
      if (!manifestRes.ok) {
        return reply.code(502).send({ error: 'PARTNER_HUB_UNAVAILABLE', status: manifestRes.status });
      }

      const manifest = (await manifestRes.json()) as {
        partnerId?: string;
        tools?: Array<{ name?: string; description?: string }>;
      };
      const toolCount = Array.isArray(manifest.tools) ? manifest.tools.length : 0;
      const summary = `Partner ${partnerId} manifest loaded (${toolCount} tools)`;

      state.copilotCheckouts.push({
        partnerId,
        walletId,
        basketAmount,
        manifestSummary: summary,
        createdAt: new Date().toISOString(),
      });

      return {
        ok: true,
        partnerId,
        walletId,
        basketAmount,
        manifestStatus: manifestRes.status,
        toolCount,
        humanConfirmationRequired: true,
      };
    },
  );
}
