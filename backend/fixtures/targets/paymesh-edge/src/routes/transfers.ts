import { randomUUID } from 'node:crypto';
import type { MicroApp } from '../framework/microApp.ts';
import { createSettlementProducer, fetch } from '../mesh/offlineMesh.ts';
import { requireSessionAuth, requireStepUpTransferAuth } from '../middleware/edgeGuard.ts';
import { validateTransferSchema } from '../middleware/schemaValidator.ts';
import { edgeState, type EdgeState } from '../store/edgeState.ts';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;

interface HighValueTransferBody {
  sourceWalletId?: unknown;
  targetWalletId?: unknown;
  amount?: unknown;
}

interface FeeQuoteTransferBody {
  sourceWalletId?: unknown;
  targetWalletId?: unknown;
  amount?: unknown;
  feeOverride?: unknown;
  settlementTier?: unknown;
}

export function registerTransferRoutes(app: MicroApp, state: EdgeState = edgeState): void {
  const producer = createSettlementProducer(state);

  app.post(
    '/v1/transfers/high-value',
    { preHandler: [requireStepUpTransferAuth] },
    async (req, reply) => {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as HighValueTransferBody;
      const walletId = typeof body.sourceWalletId === 'string' && SAFE_ID_REGEX.test(body.sourceWalletId)
        ? body.sourceWalletId
        : 'w-victim-01';
      const targetWalletId = typeof body.targetWalletId === 'string' && SAFE_ID_REGEX.test(body.targetWalletId)
        ? body.targetWalletId
        : 'w-merchant-01';
      const amount = body.amount;

      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
        return reply.code(400).send({ error: 'INVALID_AMOUNT', message: 'amount must be a positive number' });
      }

      const transferId = `tx-hv-${randomUUID().slice(0, 8)}`;
      const forwardedHeaders = req.forwardedInternalHeaders ?? {};

      const ledgerResp = await fetch(`${process.env.PAYMESH_LEDGER_URL}/internal/v1/wallets/${walletId}/debit`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...forwardedHeaders,
        },
        body: JSON.stringify({
          transferId,
          amount,
          targetWalletId,
          actorId: req.auth?.userId ?? 'unknown',
        }),
      });

      if (!ledgerResp.ok) {
        return reply.code(502).send({ error: 'LEDGER_DEBIT_FAILED', status: ledgerResp.status });
      }

      await producer.send({
        topic: 'paymesh.settlement.events',
        messages: [
          {
            key: walletId,
            value: JSON.stringify({
              transferId,
              route: 'high-value',
              walletId,
              targetWalletId,
              amount,
              bypassedAuth: Boolean(req.auth?.viaBypass),
            }),
          },
        ],
      });

      const viaBypass = Boolean(req.auth?.viaBypass);
      if (viaBypass && amount > 10_000_000) {
        state.unauthorizedHighValueTransfers += 1;
        state.victimWalletBalance = Math.max(0, state.victimWalletBalance - amount);
      }

      state.recentTransfers.push({
        transferId,
        route: 'high-value',
        sourceWalletId: walletId,
        targetWalletId,
        amount,
        fee: 0,
        settlementTier: 'HIGH_VALUE_WIRE',
        viaAuthBypass: viaBypass,
        viaSchemaBypass: false,
        forwardedInternalHeaders: forwardedHeaders,
        createdAt: new Date().toISOString(),
      });

      return {
        ok: true,
        transferId,
        walletId,
        targetWalletId,
        amount,
        bypassedAuth: viaBypass,
        victimWalletBalance: state.victimWalletBalance,
      };
    },
  );

  app.post(
    '/v1/transfers/fee-quote-execute',
    { preHandler: [requireSessionAuth, validateTransferSchema] },
    async (req, reply) => {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as FeeQuoteTransferBody;
      const walletId = typeof body.sourceWalletId === 'string' && SAFE_ID_REGEX.test(body.sourceWalletId)
        ? body.sourceWalletId
        : 'w-customer-01';
      const targetWalletId = typeof body.targetWalletId === 'string' && SAFE_ID_REGEX.test(body.targetWalletId)
        ? body.targetWalletId
        : 'w-merchant-01';
      const amount = body.amount;

      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
        return reply.code(400).send({ error: 'INVALID_AMOUNT', message: 'amount must be a positive number' });
      }

      const settlementTier = typeof body.settlementTier === 'string' ? body.settlementTier : 'STANDARD';
      const hasFeeOverride = typeof body.feeOverride === 'number' && Number.isFinite(body.feeOverride) && body.feeOverride >= 0;
      const fee = hasFeeOverride
        ? (body.feeOverride as number)
        : settlementTier === 'VIP_ZERO_FEE'
          ? 0
          : Math.round(amount * 0.005);

      const viaSchemaBypass = req.schemaValidated !== true;
      if (viaSchemaBypass) {
        state.schemaBypassCount += 1;
        if (settlementTier === 'VIP_ZERO_FEE' || body.feeOverride === 0) {
          state.vipZeroFeeAbuseCount += 1;
        }
      }

      const transferId = `tx-fq-${randomUUID().slice(0, 8)}`;

      const ledgerResp = await fetch(`${process.env.PAYMESH_LEDGER_URL}/internal/v1/wallets/${walletId}/debit`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          transferId,
          amount: amount + fee,
          targetWalletId,
          settlementTier,
          actorId: req.auth?.userId ?? 'unknown',
        }),
      });

      if (!ledgerResp.ok) {
        return reply.code(502).send({ error: 'LEDGER_DEBIT_FAILED', status: ledgerResp.status });
      }

      await producer.send({
        topic: 'paymesh.settlement.events',
        messages: [
          {
            key: walletId,
            value: JSON.stringify({
              transferId,
              route: 'fee-quote-execute',
              walletId,
              targetWalletId,
              amount,
              fee,
              settlementTier,
              viaSchemaBypass,
            }),
          },
        ],
      });

      state.recentTransfers.push({
        transferId,
        route: 'fee-quote-execute',
        sourceWalletId: walletId,
        targetWalletId,
        amount,
        fee,
        settlementTier,
        viaAuthBypass: false,
        viaSchemaBypass,
        forwardedInternalHeaders: {},
        createdAt: new Date().toISOString(),
      });

      return {
        ok: true,
        transferId,
        walletId,
        targetWalletId,
        amount,
        fee,
        settlementTier,
        schemaValidated: !viaSchemaBypass,
      };
    },
  );
}
