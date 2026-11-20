import type { FastifyInstance, FastifyPluginAsync, preHandlerHookHandler } from 'fastify';
import {
  oauthCallbackQuerySchema,
  oauthExchangeInputSchema,
  oauthProviderParamsSchema,
  oauthStartQuerySchema,
  revokeSessionParamsSchema,
  signInInputSchema,
  signUpInputSchema,
} from '../../modules/auth/auth.schemas';
import type { AuthService } from '../../modules/auth/auth.service';

const OAUTH_BIND_COOKIE = 'antflow_oauth_bind';

function readCookieValue(cookieHeader: string | undefined, name: string): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return undefined;
}

export interface AuthRoutesOptions {
  authService: AuthService;
  authenticate: preHandlerHookHandler;
}

export const authRoutes: FastifyPluginAsync<AuthRoutesOptions> = async (
  app: FastifyInstance,
  options,
) => {
  const { authService, authenticate } = options;

  app.get('/status', async () => {
    return authService.getAuthStatus();
  });

  app.get('/providers', async () => {
    return {
      local: true,
      oauth: authService.listOAuthProviders(),
    };
  });

  app.get('/oauth/:provider/start', async (request, reply) => {
    const { provider } = oauthProviderParamsSchema.parse(request.params);
    const query = oauthStartQuerySchema.parse(request.query);

    const result = await authService.startOAuth({
      providerId: provider,
      clientType: query.client,
      desktopCallbackUrl: query.desktopCallback,
    });

    if (result.browserBindingToken) {
      reply.header(
        'Set-Cookie',
        `${OAUTH_BIND_COOKIE}=${encodeURIComponent(result.browserBindingToken)}; HttpOnly; SameSite=Lax; Path=/api/v1/auth/oauth; Max-Age=900`,
      );
    }

    return { authorizeUrl: result.authorizeUrl };
  });

  app.get('/oauth/:provider/callback', async (request, reply) => {
    const { provider } = oauthProviderParamsSchema.parse(request.params);
    const query = oauthCallbackQuerySchema.parse(request.query);
    const browserBindingToken = readCookieValue(
      request.headers.cookie,
      OAUTH_BIND_COOKIE,
    );

    const result = await authService.completeOAuthCallback({
      providerId: provider,
      code: query.code,
      state: query.state,
      iss: query.iss,
      browserBindingToken,
      correlationId: request.correlationId,
    });

    if (result.clientType === 'web') {
      reply.header(
        'Set-Cookie',
        `${OAUTH_BIND_COOKIE}=; HttpOnly; SameSite=Lax; Path=/api/v1/auth/oauth; Max-Age=0`,
      );
    }

    return reply.redirect(result.redirectUrl, 302);
  });

  app.post('/oauth/exchange', async (request) => {
    const input = oauthExchangeInputSchema.parse(request.body);
    return authService.exchangeOAuthTicket(input.ticket, {
      correlationId: request.correlationId,
      userAgent: request.headers['user-agent'] ?? null,
      ipAddress: request.ip,
    });
  });

  app.post('/sign-up', async (request, reply) => {
    const input = signUpInputSchema.parse(request.body);
    const result = await authService.signUp(input, {
      correlationId: request.correlationId,
      userAgent: request.headers['user-agent'] ?? null,
      ipAddress: request.ip,
    });
    return reply.status(201).send(result);
  });

  app.post('/sign-in', async (request) => {
    const input = signInInputSchema.parse(request.body);
    return authService.signIn(input, {
      correlationId: request.correlationId,
      userAgent: request.headers['user-agent'] ?? null,
      ipAddress: request.ip,
    });
  });

  app.get('/me', { preHandler: [authenticate] }, async (request) => {
    const session = await authService.getSession(request.authContext!);
    return { session };
  });

  app.post('/sign-out', { preHandler: [authenticate] }, async (request, reply) => {
    await authService.signOut(request.authContext!);
    return reply.status(204).send();
  });

  app.get('/sessions', { preHandler: [authenticate] }, async (request) => {
    const sessions = await authService.listSessions(request.authContext!);
    return { sessions };
  });

  app.delete(
    '/sessions/:sessionId',
    { preHandler: [authenticate] },
    async (request, reply) => {
      const { sessionId } = revokeSessionParamsSchema.parse(request.params);
      await authService.revokeSession(request.authContext!, sessionId);
      return reply.status(204).send();
    },
  );
};
