import type { FastifyReply, FastifyRequest } from 'fastify';
import { verifyFixtureJwt, type FixtureJwtPayload } from './jwt';

declare module 'fastify' {
  interface FastifyRequest {
    user?: FixtureJwtPayload;
  }
}

export async function requireAuth(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : undefined;
  const payload = token ? verifyFixtureJwt(token) : null;
  if (!payload) {
    await reply.code(401).send({ error: 'unauthorized' });
    return;
  }
  req.user = payload;
}

export function requireRole(role: FixtureJwtPayload['role']) {
  return async function (req: FastifyRequest, reply: FastifyReply): Promise<void> {
    if (req.user?.role !== role) {
      await reply.code(403).send({ error: 'forbidden' });
    }
  };
}
