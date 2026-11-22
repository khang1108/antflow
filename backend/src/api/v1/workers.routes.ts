import type { FastifyInstance, FastifyPluginAsync, preHandlerHookHandler } from 'fastify';
import {
  createJdVersionBodySchema,
  createWorkerSchema,
  grantCapabilitiesBodySchema,
  transitionWorkerLifecycleSchema,
  updateWorkerProfileSchema,
  workerGrantParamsSchema,
  workerIdParamsSchema,
} from '../../modules/workers/workers.schemas';
import type { WorkerService } from '../../modules/workers/workers.service';

export interface WorkersRoutesOptions {
  workerService: WorkerService;
  authenticate: preHandlerHookHandler;
}

export const workersRoutes: FastifyPluginAsync<WorkersRoutesOptions> = async (
  app: FastifyInstance,
  options,
) => {
  const { workerService, authenticate } = options;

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
    const workers = await workerService.listWorkers({
      orgId: ctx.orgId,
      actorId: ctx.actorId,
      correlationId: ctx.correlationId,
    });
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

  app.post('/', async (request, reply) => {
    const ctx = request.authContext!;
    const body = createWorkerSchema.parse(request.body);
    const created = await workerService.createWorker(
      {
        orgId: ctx.orgId,
        actorId: ctx.actorId,
        correlationId: ctx.correlationId,
      },
      body,
    );
    return reply.status(201).send(created);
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

  app.delete('/:workerId', async (request) => {
    const ctx = request.authContext!;
    const { workerId } = workerIdParamsSchema.parse(request.params);
    return workerService.deleteWorker(
      {
        orgId: ctx.orgId,
        actorId: ctx.actorId,
        correlationId: ctx.correlationId,
      },
      workerId,
    );
  });
};
