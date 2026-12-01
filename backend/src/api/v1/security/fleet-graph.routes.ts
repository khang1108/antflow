import { z } from 'zod';
import { ValidationError } from '../../../core/errors';
import {
  targetCodeGraphQuerySchema,
  targetCodeSnippetQuerySchema,
} from '../../../engine/code-graph/views/graphProjection';
import { responseRedactor, targetIdParamsSchema, toCtx, type SecurityRouteRegistrar } from './shared';

const fleetGraphQuerySchema = z.discriminatedUnion('query', [
  z.object({ query: z.literal('overview') }),
  z.object({
    query: z.literal('related_services'),
    targetId: z.string().trim().min(1).max(120).optional(),
    channel: z.string().trim().min(1).max(300).optional(),
  }),
  z.object({
    query: z.literal('cve_impact'),
    package: z.string().trim().min(1).max(200),
    symbols: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  }),
  z.object({
    query: z.literal('cross_service_attack_paths'),
    targetId: z.string().trim().min(1).max(120).optional(),
  }),
  z.object({
    query: z.literal('trust_gaps'),
    targetId: z.string().trim().min(1).max(120).optional(),
  }),
]);

const fleetDispatchPlanSchema = z.object({
  package: z.string().trim().min(1).max(200).optional(),
  symbols: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
  targetId: z.string().trim().min(1).max(120).optional(),
  channel: z.string().trim().min(1).max(300).optional(),
});

export const registerFleetGraphRoutes: SecurityRouteRegistrar = (app, options) => {
  const service = options.fleetGraphService!;

  app.get<{ Querystring: { refresh?: string } }>('/fleet-graph', async (request) => {
    const forceRefresh = request.query?.refresh === 'true';
    const result = await service.getFleetGraph(toCtx(request).orgId, { forceRefresh });
    return responseRedactor.redactObject(result);
  });

  app.post('/fleet-graph/query', async (request) => {
    const parsed = fleetGraphQuerySchema.safeParse(request.body);
    if (!parsed.success) {
      throw new ValidationError('Invalid fleet graph query payload', parsed.error.issues);
    }
    const result = await service.queryFleetGraph(toCtx(request).orgId, parsed.data);
    return responseRedactor.redactObject(result);
  });

  app.post('/fleet-graph/dispatch-plan', async (request) => {
    const parsed = fleetDispatchPlanSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      throw new ValidationError('Invalid fleet dispatch plan payload', parsed.error.issues);
    }
    const result = await service.planFleetDispatch(toCtx(request).orgId, parsed.data);
    return responseRedactor.redactObject(result);
  });

  app.get('/targets/:id/code-graph', async (request) => {
    const ctx = toCtx(request);
    const { id } = targetIdParamsSchema.parse(request.params);
    const parsedQuery = targetCodeGraphQuerySchema.safeParse(request.query ?? {});
    if (!parsedQuery.success) {
      throw new ValidationError('Invalid code-graph query parameters', parsedQuery.error.issues);
    }
    const query = parsedQuery.data;

    let cveFilter: { package: string; symbols?: readonly string[] } | undefined;
    if (query.package) {
      cveFilter = {
        package: query.package,
        ...(query.symbols
          ? {
              symbols: query.symbols
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean),
            }
          : {}),
      };
    }

    const shieldByRoutePath = new Map<string, 'active' | 'pending_approval'>();
    let diffFilesOverride: string[] | undefined;

    if (query.incidentId && options.incidents) {
      const { incident } = await options.incidents.get(ctx, query.incidentId);
      if (incident.targetId !== id) {
        throw new ValidationError(`Incident '${query.incidentId}' belongs to target '${incident.targetId}', not '${id}'`);
      }

      if (!cveFilter && incident.detail.digest?.package) {
        cveFilter = {
          package: incident.detail.digest.package,
          ...(incident.detail.digest.symbolsVerified
            ? { symbols: incident.detail.digest.vulnerableSymbols }
            : {}),
        };
      }

      const pathFiles = new Set<string>();
      for (const rp of incident.detail.reachability ?? []) {
        for (const f of rp.filesInPath) pathFiles.add(f);
      }
      for (const f of incident.detail.hypothesis?.affectedFiles ?? []) {
        pathFiles.add(f);
      }
      if (pathFiles.size > 0) {
        diffFilesOverride = [...pathFiles];
      }

      if (options.containment) {
        const containmentView = await options.containment.getForIncident(ctx, query.incidentId);
        for (const action of containmentView.actions) {
          if (action.status === 'active') {
            shieldByRoutePath.set(action.rule.path, 'active');
          } else if (action.status === 'pending_approval' && !shieldByRoutePath.has(action.rule.path)) {
            shieldByRoutePath.set(action.rule.path, 'pending_approval');
          }
        }
      }
    }

    const result = await service.getTargetProjectedGraph(ctx.orgId, id, {
      lens: query.lens,
      includeGuarded: query.includeGuarded === 'true',
      cveFilter,
      shieldByRoutePath,
      diffFilesOverride,
      forceRefresh: query.refresh === 'true',
    });

    return responseRedactor.redactObject(result);
  });

  app.get('/targets/:id/code-snippet', async (request) => {
    const ctx = toCtx(request);
    const { id } = targetIdParamsSchema.parse(request.params);
    const parsedQuery = targetCodeSnippetQuerySchema.safeParse(request.query ?? {});
    if (!parsedQuery.success) {
      throw new ValidationError('Invalid code-snippet query parameters', parsedQuery.error.issues);
    }
    const result = await service.getTargetCodeSnippet(ctx.orgId, id, parsedQuery.data);
    return responseRedactor.redactObject(result);
  });
};
