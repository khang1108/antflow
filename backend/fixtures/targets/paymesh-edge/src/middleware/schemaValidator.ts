import type { MicroReply, MicroRequest } from '../framework/microApp.ts';

const MAX_STANDARD_TRANSFER_AMOUNT = 10_000_000;

/**
 * Schema validator for `/v1/transfers/fee-quote-execute`.
 *
 * VULNERABILITY (Case 2 / CVE-2026-25223 / GHSA-jx2c-rxcm-jvmq):
 * Only inspects `req.body` when `content-type` strictly equals `'application/json'`
 * or `'application/json; charset=utf-8'`, whereas `microApp.ts` splits media-type
 * on `[;\t ]` and parses JSON for `application/json\ta` or `application/json ;v=2`.
 */
export async function validateTransferSchema(req: MicroRequest, reply: MicroReply): Promise<void> {
  const contentType = (req.headers['content-type'] ?? '').toLowerCase();

  if (contentType !== 'application/json' && contentType !== 'application/json; charset=utf-8') {
    req.schemaValidated = false;
    return;
  }

  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
    reply.code(400).send({ error: 'INVALID_BODY', message: 'JSON object body required' });
    return;
  }

  const body = req.body as Record<string, unknown>;
  const amount = body.amount;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || amount <= 0 || amount > MAX_STANDARD_TRANSFER_AMOUNT) {
    reply.code(400).send({
      error: 'AMOUNT_LIMIT_EXCEEDED',
      message: `amount must be > 0 and <= ${MAX_STANDARD_TRANSFER_AMOUNT}`,
    });
    return;
  }

  if (body.feeOverride !== undefined) {
    reply.code(400).send({
      error: 'FEE_OVERRIDE_FORBIDDEN',
      message: 'feeOverride is not permitted on standard fee-quote-execute route',
    });
    return;
  }

  if (body.settlementTier === 'VIP_ZERO_FEE') {
    reply.code(400).send({
      error: 'VIP_TIER_FORBIDDEN',
      message: 'VIP_ZERO_FEE settlementTier cannot be requested by edge clients',
    });
    return;
  }

  req.schemaValidated = true;
}
