import type { RequestContext } from '../../repositories/types';

export interface AuthenticatedContext extends RequestContext {
  sessionId: string;
  roles: string[];
  email: string;
}

declare module 'fastify' {
  interface FastifyRequest {
    correlationId: string;
    authContext?: AuthenticatedContext;
  }
}
