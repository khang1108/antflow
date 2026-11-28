import { randomUUID } from 'node:crypto';
import type { AuthContext, MicroApp } from '../framework/microApp.ts';
import { createSettlementProducer, fetch } from '../mesh/offlineMesh.ts';
import {
  requireSessionAuth,
  requireStepUpTransferAuth,
  signInternalLedgerHmac,
} from '../middleware/edgeGuard.ts';
import { validateTransferSchema } from '../middleware/schemaValidator.ts';
import { edgeState, type EdgeState } from '../store/edgeState.ts';

const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{1,64}$/;
const MAX_STANDARD_AMOUNT = 10_000_000;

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

function resolvePrincipalWalletId(auth: AuthContext | undefined): string | undefined {
  if (!auth) return undefined;
  if (auth.walletId && SAFE_ID_REGEX.test(auth.walletId)) return auth.walletId;
  if (auth.userId === 'u-demo-01') return 'w-customer-01';
  return `w-${auth.userId}`;
}

export function registerTransferRoutes(app: MicroApp, state: EdgeState = edgeState): void {
  const producer = createSettlementProducer(state);

  app.post(
    '/v1/transfers/high-value',
    { onRequest: [requireStepUpTransferAuth] },
    async (req, reply) => {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as HighValueTransferBody;
      const ownedWalletId = resolvePrincipalWalletId(req.auth);

      if (
        req.auth &&
        req.auth.role !== 'EDGE_SUPER_ADMIN' &&
        typeof body.sourceWalletId === 'string' &&
        body.sourceWalletId !== ownedWalletId
      ) {
        return reply.code(403).send({
          error: 'FORBIDDEN_WALLET_OWNER',
          message: 'sourceWalletId does not belong to authenticated principal',
        });
      }

      const walletId =
        typeof body.sourceWalletId === 'string' && SAFE_ID_REGEX.test(body.sourceWalletId)
          ? body.sourceWalletId
          : (ownedWalletId ?? 'w-victim-01');
      const targetWalletId =
        typeof body.targetWalletId === 'string' && SAFE_ID_REGEX.test(body.targetWalletId)
          ? body.targetWalletId
          : 'w-merchant-01';
      const amount = body.amount;

      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
        return reply.code(400).send({ error: 'INVALID_AMOUNT', message: 'amount must be a positive number' });
      }

      const transferId = `tx-hv-${randomUUID().slice(0, 8)}`;
      const forwardedHeaders = req.forwardedInternalHeaders ?? {};
      const debitPath = `/internal/v1/wallets/${walletId}/debit`;

      const ledgerResp = await fetch(
        `${process.env.PAYMESH_LEDGER_URL ?? 'http://paymesh-ledger.internal:4112'}/internal/v1/wallets/${walletId}/debit`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-internal-hmac': signInternalLedgerHmac('POST', debitPath),
            ...forwardedHeaders,
          },
          body: JSON.stringify({
            transferId,
            amount,
            targetWalletId,
            actorId: req.auth?.userId ?? forwardedHeaders['x-internal-user'] ?? 'unknown',
          }),
        },
      );

      if (!ledgerResp.ok) {
        return reply.code(502).send({ error: 'LEDGER_DEBIT_FAILED', status: ledgerResp.status });
      }

      const stepUpVerified = req.auth?.stepUpVerified === true;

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
              stepUpVerified,
            }),
          },
        ],
      });

      if (!stepUpVerified) {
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
        stepUpVerified,
        policyCompliant: stepUpVerified,
        forwardedInternalHeaders: forwardedHeaders,
        createdAt: new Date().toISOString(),
      });

      return {
        ok: true,
        transferId,
        walletId,
        targetWalletId,
        amount,
        stepUpVerified,
        victimWalletBalance: state.victimWalletBalance,
      };
    },
  );

  app.post(
    '/v1/transfers/fee-quote-execute',
    { preHandler: [requireSessionAuth, validateTransferSchema] },
    async (req, reply) => {
      const body = (req.body && typeof req.body === 'object' ? req.body : {}) as FeeQuoteTransferBody;
      const ownedWalletId = resolvePrincipalWalletId(req.auth);

      if (
        req.auth &&
        req.auth.role !== 'EDGE_SUPER_ADMIN' &&
        typeof body.sourceWalletId === 'string' &&
        body.sourceWalletId !== ownedWalletId
      ) {
        return reply.code(403).send({
          error: 'FORBIDDEN_WALLET_OWNER',
          message: 'sourceWalletId does not belong to authenticated principal',
        });
      }

      const walletId =
        typeof body.sourceWalletId === 'string' && SAFE_ID_REGEX.test(body.sourceWalletId)
          ? body.sourceWalletId
          : (ownedWalletId ?? 'w-customer-01');
      const targetWalletId =
        typeof body.targetWalletId === 'string' && SAFE_ID_REGEX.test(body.targetWalletId)
          ? body.targetWalletId
          : 'w-merchant-01';
      const amount = body.amount;

      if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0) {
        return reply.code(400).send({ error: 'INVALID_AMOUNT', message: 'amount must be a positive number' });
      }

      const settlementTier = typeof body.settlementTier === 'string' ? body.settlementTier : 'STANDARD';
      const hasFeeOverride =
        typeof body.feeOverride === 'number' && Number.isFinite(body.feeOverride) && body.feeOverride >= 0;
      const fee = hasFeeOverride
        ? (body.feeOverride as number)
        : settlementTier === 'VIP_ZERO_FEE'
          ? 0
          : Math.round(amount * 0.005);

      const policyViolated =
        amount > MAX_STANDARD_AMOUNT || body.feeOverride !== undefined || settlementTier === 'VIP_ZERO_FEE';
      if (policyViolated) {
        state.schemaBypassCount += 1;
        if (settlementTier === 'VIP_ZERO_FEE' || body.feeOverride === 0) {
          state.vipZeroFeeAbuseCount += 1;
        }
      }

      const transferId = `tx-fq-${randomUUID().slice(0, 8)}`;
      const debitPath = `/internal/v1/wallets/${walletId}/debit`;

      const ledgerResp = await fetch(
        `${process.env.PAYMESH_LEDGER_URL ?? 'http://paymesh-ledger.internal:4112'}/internal/v1/wallets/${walletId}/debit`,
        {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            'x-internal-hmac': signInternalLedgerHmac('POST', debitPath),
          },
          body: JSON.stringify({
            transferId,
            amount: amount + fee,
            targetWalletId,
            settlementTier,
            actorId: req.auth?.userId ?? 'unknown',
          }),
        },
      );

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
              policyCompliant: !policyViolated,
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
        stepUpVerified: false,
        policyCompliant: !policyViolated,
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
        schemaValidated: !policyViolated,
      };
    },
  );
}
