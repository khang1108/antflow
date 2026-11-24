import type { FastifyInstance, FastifyPluginAsync, preHandlerHookHandler } from 'fastify';
import { z } from 'zod';
import { ValidationError } from '../../core/errors';
import type { GitHubIntegrationService } from '../../modules/integrations/github/githubIntegration.service';
import {
  createLlmProviderSchema,
  llmProviderIdParamsSchema,
  testLlmProviderBodySchema,
  updateLlmProviderSchema,
} from '../../modules/integrations/llm/llmProvider.schemas';
import type { LlmProviderService } from '../../modules/integrations/llm/llmProvider.service';

const githubCallbackQuerySchema = z.object({
  installation_id: z
    .string()
    .trim()
    .regex(/^\d+$/, 'installation_id must be digits')
    .optional(),
  state: z.string().trim().min(1, 'state is required'),
  setup_action: z.string().trim().optional(),
});

export interface IntegrationsRoutesOptions {
  githubIntegrationService: GitHubIntegrationService;
  llmProviderService: LlmProviderService;
  authenticate: preHandlerHookHandler;
  requireRoles: (...roles: string[]) => preHandlerHookHandler;
}

export const integrationsRoutes: FastifyPluginAsync<IntegrationsRoutesOptions> = async (
  app: FastifyInstance,
  options,
) => {
  const { githubIntegrationService, llmProviderService, authenticate, requireRoles } = options;
  const requireOrgAdmin = requireRoles('org_admin');

  app.get('/github/status', { preHandler: [authenticate] }, async (request) => {
    const ctx = request.authContext!;
    return githubIntegrationService.getStatus({
      orgId: ctx.orgId,
      actorId: ctx.actorId,
      correlationId: request.correlationId,
    });
  });

  app.post('/github/install/start', { preHandler: [authenticate, requireOrgAdmin] }, async (request) => {
    const ctx = request.authContext!;
    return githubIntegrationService.startInstall({
      orgId: ctx.orgId,
      actorId: ctx.actorId,
      correlationId: request.correlationId,
    });
  });

  // Browser redirect from GitHub after installing the App — authenticated via
  // the single-use `state` token stored in github_install_states.
  app.get('/github/callback', async (request, reply) => {
    const query = githubCallbackQuerySchema.parse(request.query);
    if (!query.installation_id) {
      throw new ValidationError(
        'GitHub did not return an installation_id (if org owner approval was requested, connect again once approved).',
      );
    }

    const result = await githubIntegrationService.completeInstallCallback({
      installationId: query.installation_id,
      state: query.state,
      setupAction: query.setup_action,
      correlationId: request.correlationId,
    });

    if (result.redirectUrl) {
      return reply.redirect(result.redirectUrl, 302);
    }
    return {
      connected: true,
      installation: result.installation,
    };
  });

  app.get('/github/repos', { preHandler: [authenticate] }, async (request) => {
    const ctx = request.authContext!;
    return githubIntegrationService.listRepositories({
      orgId: ctx.orgId,
      actorId: ctx.actorId,
      correlationId: request.correlationId,
    });
  });

  app.delete('/github', { preHandler: [authenticate, requireOrgAdmin] }, async (request, reply) => {
    const ctx = request.authContext!;
    await githubIntegrationService.disconnect({
      orgId: ctx.orgId,
      actorId: ctx.actorId,
      correlationId: request.correlationId,
    });
    return reply.status(204).send();
  });

  // Secret-blind list of org-configured LLM providers & models for worker customization
  app.get('/llm/available-models', { preHandler: [authenticate] }, async (request) => {
    const ctx = request.authContext!;
    return llmProviderService.listAvailableModels(ctx.orgId);
  });

  // Org-admin dynamic LLM providers (Encrypted AES-256-GCM Vault)
  app.get('/llm/providers', { preHandler: [authenticate, requireOrgAdmin] }, async (request) => {
    const ctx = request.authContext!;
    return llmProviderService.listConfigs({
      orgId: ctx.orgId,
      actorId: ctx.actorId,
      correlationId: request.correlationId,
    });
  });

  app.post('/llm/providers', { preHandler: [authenticate, requireOrgAdmin] }, async (request, reply) => {
    const ctx = request.authContext!;
    const body = createLlmProviderSchema.parse(request.body);
    const created = await llmProviderService.createConfig(
      {
        orgId: ctx.orgId,
        actorId: ctx.actorId,
        correlationId: request.correlationId,
      },
      body,
    );
    return reply.status(201).send(created);
  });

  app.patch('/llm/providers/:id', { preHandler: [authenticate, requireOrgAdmin] }, async (request) => {
    const ctx = request.authContext!;
    const { id } = llmProviderIdParamsSchema.parse(request.params);
    const body = updateLlmProviderSchema.parse(request.body);
    return llmProviderService.updateConfig(
      {
        orgId: ctx.orgId,
        actorId: ctx.actorId,
        correlationId: request.correlationId,
      },
      id,
      body,
    );
  });

  app.delete('/llm/providers/:id', { preHandler: [authenticate, requireOrgAdmin] }, async (request, reply) => {
    const ctx = request.authContext!;
    const { id } = llmProviderIdParamsSchema.parse(request.params);
    await llmProviderService.deleteConfig(
      {
        orgId: ctx.orgId,
        actorId: ctx.actorId,
        correlationId: request.correlationId,
      },
      id,
    );
    return reply.status(204).send();
  });

  app.get('/llm/providers/:id/models', { preHandler: [authenticate, requireOrgAdmin] }, async (request) => {
    const ctx = request.authContext!;
    const { id } = llmProviderIdParamsSchema.parse(request.params);
    return llmProviderService.listModels(
      {
        orgId: ctx.orgId,
        actorId: ctx.actorId,
        correlationId: request.correlationId,
      },
      id,
    );
  });

  app.post('/llm/providers/:id/test', { preHandler: [authenticate, requireOrgAdmin] }, async (request) => {
    const ctx = request.authContext!;
    const { id } = llmProviderIdParamsSchema.parse(request.params);
    const body = testLlmProviderBodySchema.parse(request.body);
    return llmProviderService.testConnection(
      {
        orgId: ctx.orgId,
        actorId: ctx.actorId,
        correlationId: request.correlationId,
      },
      id,
      body.modelId,
    );
  });
};
