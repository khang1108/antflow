import type { MicroReply, MicroRequest } from '../framework/microApp.ts';

const MAX_STANDARD_TRANSFER_AMOUNT = 10_000_000;
const JSON_CONTENT_TYPE = 'application/json; charset=utf-8';

/**
 * Request body schema validator for standard fee-quoted transfers.
 */
export async function validateTransferSchema(req: MicroRequest, reply: MicroReply): Promise<void> {
  const rawContentType = req.headers['content-type'] ?? '';
  const mediaType =
    rawContentType.toLowerCase() === JSON_CONTENT_TYPE
      ? 'application/json'
      : (rawContentType.split(';', 1)[0]?.trim().toLowerCase() ?? '');

  if (mediaType !== 'application/json') {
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
