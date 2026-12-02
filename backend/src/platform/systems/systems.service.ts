import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import type { AuditRepository } from '../../core/auditRepository';
import type { Clock } from '../../core/security';
import type { RequestContext } from '../../core/context';
import {
  systemOverridesSchema,
  type SystemDescriptor,
  type SystemOverrides,
} from '../../contracts/system';
import type { FleetKnowledgeGraph } from '../../engine/code-graph/fleetGraph';
import type { SecurityTargetsRepository } from '../targets/targets.repository';
import { deriveSystems, systemOfTarget } from './systemDerivation';
import type { SystemOverridesRepository } from './systemOverrides.repository';

export interface SystemsServiceDeps {
  targetsRepo: Pick<SecurityTargetsRepository, 'listByOrg'>;
  overrides: SystemOverridesRepository;
  /** Fleet graph over every onboarded target of the org (cached by FleetGraphService). */
  fleetGraph: (orgId: string) => Promise<Pick<FleetKnowledgeGraph, 'crossServiceLinks'>>;
  audits: Pick<AuditRepository, 'append'>;
  clock: Clock;
}

export interface SystemsListResult {
  systems: SystemDescriptor[];
  overrides: SystemOverrides;
}

export interface SystemsService {
  list(orgId: string): Promise<SystemsListResult>;
  get(orgId: string, systemId: string): Promise<SystemDescriptor>;
  /** The system a target belongs to (a target with no links is a system of one, §14.2 D4). */
  forTarget(orgId: string, targetId: string): Promise<SystemDescriptor>;
  /** Resolves `systemId` or `targetId` to a runnable system; refuses an over-sized one. */
  resolveRunnable(orgId: string, ref: { systemId?: string; targetId?: string }): Promise<SystemDescriptor>;
  putOverrides(ctx: RequestContext, input: unknown): Promise<SystemsListResult>;
}

export function createSystemsService(deps: SystemsServiceDeps): SystemsService {
  async function derive(orgId: string): Promise<SystemsListResult> {
    const [targets, overrides, fleet] = await Promise.all([
      deps.targetsRepo.listByOrg(orgId),
      deps.overrides.get(orgId),
      deps.fleetGraph(orgId),
    ]);
    const systems = deriveSystems(
      targets.map((t) => ({
        targetId: t.targetId,
        displayName: t.displayName,
        gatewayFronted: Boolean(t.manifest.production?.upstreamUrl),
      })),
      fleet.crossServiceLinks,
      overrides,
    );
    return { systems, overrides: overrides ?? { groups: [] } };
  }

  const service: SystemsService = {
    list: derive,
    async get(orgId, systemId) {
      const { systems } = await derive(orgId);
      const found = systems.find((s) => s.systemId === systemId);
      if (!found) throw new NotFoundError(`System '${systemId}' not found`);
      return found;
    },
    async forTarget(orgId, targetId) {
      const { systems } = await derive(orgId);
      const found = systemOfTarget(systems, targetId);
      if (!found) throw new NotFoundError(`Target '${targetId}' not found`);
      return found;
    },
    async resolveRunnable(orgId, ref) {
      const system = ref.systemId
        ? await service.get(orgId, ref.systemId)
        : ref.targetId
          ? await service.forTarget(orgId, ref.targetId)
          : null;
      if (!system) throw new ValidationError('systemId or targetId is required');
      if (system.error) throw new ConflictError(system.error);
      return system;
    },
    async putOverrides(ctx, input) {
      const parsed = systemOverridesSchema.safeParse(input);
      if (!parsed.success) throw new ValidationError('Invalid system overrides', parsed.error.issues);
      const onboarded = new Set((await deps.targetsRepo.listByOrg(ctx.orgId)).map((t) => t.targetId));
      // §14.3: an override never adds a target that is not onboarded.
      const unknown = parsed.data.groups.flatMap((g) => g.targetIds).filter((id) => !onboarded.has(id));
      if (unknown.length > 0) {
        throw new ValidationError(`Unknown target(s) in system overrides: ${[...new Set(unknown)].join(', ')}`);
      }
      const nowIso = deps.clock.now().toISOString();
      await deps.overrides.put(ctx.orgId, parsed.data, ctx.actorId, nowIso);
      await deps.audits.append(ctx, {
        action: 'security:systems:overrides_updated',
        targetType: 'organization',
        targetId: ctx.orgId,
        outcome: 'success',
        evidence: { groups: parsed.data.groups.map((g) => g.targetIds) },
      });
      return derive(ctx.orgId);
    },
  };
  return service;
}
