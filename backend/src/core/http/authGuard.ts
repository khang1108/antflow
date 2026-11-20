import type { FastifyReply, FastifyRequest, preHandlerHookHandler } from 'fastify';
import { ForbiddenError, UnauthorizedError } from '../errors';

export interface SessionVerifier {
  verifyAccessToken(token: string): Promise<{
    sessionId: string;
    orgId: string;
    actorId: string;
    roles: string[];
    email: string;
  }>;
}

function extractBearerToken(request: FastifyRequest): string | null {
  const header = request.headers.authorization;
  if (!header) {
    return null;
  }
  const [scheme, token] = header.split(/\s+/);
  if (!scheme || !token || scheme.toLowerCase() !== 'bearer') {
    return null;
  }
  return token;
}

export function createAuthGuard(verifier: SessionVerifier): {
  authenticate: preHandlerHookHandler;
  requireRoles: (...requiredRoles: string[]) => preHandlerHookHandler;
} {
  const authenticate: preHandlerHookHandler = async (
    request: FastifyRequest,
    _reply: FastifyReply,
  ) => {
    const token = extractBearerToken(request);
    if (!token) {
      throw new UnauthorizedError('Missing or malformed Authorization Bearer token.');
    }

    const verified = await verifier.verifyAccessToken(token);
    request.authContext = {
      orgId: verified.orgId,
      actorId: verified.actorId,
      sessionId: verified.sessionId,
      roles: verified.roles,
      email: verified.email,
      correlationId: request.correlationId,
    };
  };

  const requireRoles = (...requiredRoles: string[]): preHandlerHookHandler => {
    return async (request: FastifyRequest) => {
      if (!request.authContext) {
        throw new UnauthorizedError('Authentication is required.');
      }
      if (requiredRoles.length === 0) {
        return;
      }
      const hasRole = requiredRoles.some((role) =>
        request.authContext!.roles.includes(role),
      );
      if (!hasRole) {
        throw new ForbiddenError(
          `Insufficient permissions. Required role: ${requiredRoles.join(' or ')}.`,
        );
      }
    };
  };

  return { authenticate, requireRoles };
}
