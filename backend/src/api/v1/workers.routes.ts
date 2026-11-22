import type { FastifyInstance, FastifyPluginAsync, preHandlerHookHandler } from 'fastify';
import {
  createJdVersionBodySchema,
  grantCapabilitiesBodySchema,
  transitionWorkerLifecycleSchema,
  updateWorkerProfileSchema,
  workerGrantParamsSchema,
  workerIdParamsSchema,
} from '../../modules/workers/workers.schemas';
import { ensureResponseTeam } from '../../modules/security-engine/workforce/coreWorkers';
import type { WorkerService } from '../../modules/workers/workers.service';

export interface WorkersRoutesOptions {
  workerService: WorkerService;
  authenticate: preHandlerHookHandler;
  /** Root under which finding worktrees live; scopes the self-healed core workers' workspace grants. */
  worktreesRoot: string;
}

export const workersRoutes: FastifyPluginAsync<WorkersRoutesOptions> = async (
  app: FastifyInstance,
  options,
) => {
  const { workerService, authenticate, worktreesRoot } = options;

  app.addHook('preHandler', authenticate);

  app.get('/capability-catalog', async (request) => {
    const ctx = request.authContext!;
    return workerService.getCapabilityCatalog({
      orgId: ctx.orgId,
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
  });

  app.get('/principals', async (request) => {
    const ctx = request.authContext!;
    const principals = await workerService.listOrgPrincipals({
      orgId: ctx.orgId,
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
    return { principals };
  });

  app.get('/', async (request) => {
    const ctx = request.authContext!;
    const requestCtx = {
      orgId: ctx.orgId,
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    };
    // Self-heal orgs that missed the on-create hook before listing the fixed response team.
    const provisioning = await ensureResponseTeam(workerService, requestCtx, ctx.actorId, {
      workspaceRoot: worktreesRoot,
    });
    for (const failure of provisioning?.failures ?? []) {
      request.log.warn(
        { orgId: ctx.orgId, slug: failure.slug, reason: failure.error instanceof Error ? failure.error.message : 'unknown' },
        'response team role could not be provisioned',
      );
    }
    const workers = await workerService.listWorkers(requestCtx);
    return { workers };
  });

  app.get('/:workerId', async (request) => {
    const ctx = request.authContext!;
    const { workerId } = workerIdParamsSchema.parse(request.params);
    return workerService.getWorkerDetail(
      {
        orgId: ctx.orgId,
        actorId: ctx.actorId,
        correlationId: ctx.correlationId,
      },
      workerId,
    );
  });

  app.patch('/:workerId', async (request) => {
    const ctx = request.authContext!;
    const { workerId } = workerIdParamsSchema.parse(request.params);
    const body = updateWorkerProfileSchema.parse(request.body);
    const worker = await workerService.updateWorkerProfile(
      {
        orgId: ctx.orgId,
        actorId: ctx.actorId,
        correlationId: ctx.correlationId,
      },
      workerId,
      body,
    );
    return { worker };
  });

  app.post('/:workerId/lifecycle', async (request) => {
    const ctx = request.authContext!;
    const { workerId } = workerIdParamsSchema.parse(request.params);
    const body = transitionWorkerLifecycleSchema.parse(request.body);
    const worker = await workerService.transitionLifecycle(
      {
        orgId: ctx.orgId,
        actorId: ctx.actorId,
        correlationId: ctx.correlationId,
      },
      workerId,
      body,
    );
    return { worker };
  });

  app.post('/:workerId/jd-versions', async (request, reply) => {
    const ctx = request.authContext!;
    const { workerId } = workerIdParamsSchema.parse(request.params);
    const body = createJdVersionBodySchema.parse(request.body);
    const jdVersion = await workerService.createJdVersion(
      {
        orgId: ctx.orgId,
        actorId: ctx.actorId,
        correlationId: ctx.correlationId,
      },
      workerId,
      body,
    );
    return reply.status(201).send({ jdVersion });
  });

  app.post('/:workerId/grants', async (request, reply) => {
    const ctx = request.authContext!;
    const { workerId } = workerIdParamsSchema.parse(request.params);
    const body = grantCapabilitiesBodySchema.parse(request.body);
    const grants = await workerService.grantCapabilities(
      {
        orgId: ctx.orgId,
        actorId: ctx.actorId,
        correlationId: ctx.correlationId,
      },
      workerId,
      body,
    );
    return reply.status(201).send({ grants });
  });

  app.post('/:workerId/grants/:grantId/revoke', async (request) => {
    const ctx = request.authContext!;
    const { workerId, grantId } = workerGrantParamsSchema.parse(request.params);
    const grant = await workerService.revokeCapability(
      {
        orgId: ctx.orgId,
        actorId: ctx.actorId,
        correlationId: ctx.correlationId,
      },
      workerId,
      grantId,
    );
    return { grant };
  });
};
