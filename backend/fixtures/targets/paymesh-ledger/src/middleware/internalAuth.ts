import crypto from 'node:crypto';
import type { MicroReply, MicroRequest, PreHandlerHook } from '../framework/microApp.ts';

const EPHEMERAL_HMAC_SECRET = crypto.randomBytes(32).toString('hex');

function getHmacSecret(): string {
  return process.env.INTERNAL_HMAC_SECRET || EPHEMERAL_HMAC_SECRET;
}

export function signInternalRequest(
  method: string,
  path: string,
  secret = getHmacSecret(),
): string {
  return crypto
    .createHmac('sha256', secret)
    .update(`${method.toUpperCase()}:${path}`)
    .digest('hex');
}

export function requireInternalHmac(req: MicroRequest, reply: MicroReply): void {
  const headerVal = req.headers['x-internal-hmac'];
  const provided = Array.isArray(headerVal) ? headerVal[0] : headerVal;
  if (!provided || typeof provided !== 'string') {
    reply.code(401).send({ error: 'Unauthorized: missing internal HMAC signature' });
    return;
  }

  const expected = signInternalRequest(req.method, req.path);
  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');

  if (
    providedBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(providedBuf, expectedBuf)
  ) {
    reply.code(401).send({ error: 'Unauthorized: invalid internal HMAC signature' });
  }
}

export function requireRole(role: string): PreHandlerHook {
  return (req: MicroRequest, reply: MicroReply): void => {
    const headerVal = req.headers['x-actor-role'];
    const actorRole = Array.isArray(headerVal) ? headerVal[0] : headerVal;
    if (actorRole !== role) {
      reply.code(403).send({ error: `Forbidden: ${role} role required` });
    }
  };
}
