import { z } from 'zod';
import { NotFoundError } from '../../../core/errors';
import { responseRedactor, toCtx, type SecurityRouteRegistrar } from './shared';

const benchRunBodySchema = z.object({ targetId: z.string().trim().min(1).max(120) }).strict();
const benchLatestQuerySchema = z.object({ targetId: z.string().trim().min(1).max(120).optional() }).strict();

export const registerBenchDemoRoutes: SecurityRouteRegistrar = (app, options) => {
  // Demo only (ANTFLOW_DEMO=1): a real-but-slow fix through the real Trust Gate and staging canary.
  app.post('/demo/canary-scenarios/:name/run', { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
    if (!options.canaryScenarios) throw new NotFoundError('Demo routes are disabled (set ANTFLOW_DEMO=1)');
    const { name } = z.object({ name: z.string().trim().min(1).max(60) }).parse(request.params);
    const body = z
      .object({ targetId: z.string().trim().min(1).max(120).default('minibank-mobile') })
      .strict()
      .parse(request.body ?? {});
    const started = await options.canaryScenarios.run(toCtx(request), { name, targetId: body.targetId });
    return reply.status(202).send(started);
  });

  // Bad Patch Bench (spec §3.6, AC-07, M4): org_admin starts a run in the background; anyone in
  // the org reads the latest result. Patch contents never leave the server, only ids and labels.
  app.post('/bench/bad-patches/run', { preHandler: options.requireRoles('org_admin') }, async (request, reply) => {
    const { targetId } = benchRunBodySchema.parse(request.body);
    const started = await options.bench.start(toCtx(request), targetId);
    return reply.status(202).send({ ...started, status: 'queued' });
  });

  app.get('/bench/bad-patches/latest', async (request) => {
    const { targetId } = benchLatestQuerySchema.parse(request.query);
    return responseRedactor.redactObject(await options.bench.latest(toCtx(request), targetId));
  });
};
