import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import type { RequestContext } from '../../core/context';
import type { BusinessInvariant } from '../../contracts/campaign';
import type { SecurityTargetsRepository } from '../../platform/targets/targets.repository';
import type { Clock } from '../../core/security/ports';
import type { BusinessInvariantsRepository } from './businessInvariants.repository';

/**
 * Design §7.2 (as amended by §14.7): business invariants are plain-language criteria. An engineer
 * declares them (or the target manifest does); they are passed verbatim to hunters and to the
 * arbiter-judge. No check is derived, frozen or reviewed — the engineer reviews judge verdicts.
 */
export interface BusinessInvariantsService {
  list(ctx: RequestContext, targetId: string): Promise<BusinessInvariant[]>;
  declare(ctx: RequestContext, targetId: string, statement: string): Promise<BusinessInvariant>;
  remove(ctx: RequestContext, invariantId: string): Promise<void>;
}

export interface BusinessInvariantsServiceDeps {
  repo: BusinessInvariantsRepository;
  targets: Pick<SecurityTargetsRepository, 'getByTargetId'>;
  clock: Clock;
}

export function createBusinessInvariantsService(deps: BusinessInvariantsServiceDeps): BusinessInvariantsService {
  async function requireTarget(orgId: string, targetId: string) {
    const target = await deps.targets.getByTargetId(orgId, targetId);
    if (!target) throw new NotFoundError(`Target '${targetId}' not found`);
    return target;
  }

  return {
    async list(ctx, targetId) {
      const target = await requireTarget(ctx.orgId, targetId);
      const stored = await deps.repo.listByTarget(ctx.orgId, targetId);
      const known = new Set(stored.map((inv) => inv.statement));
      const nowIso = deps.clock.now().toISOString();
      for (const statement of target.manifest.businessInvariants ?? []) {
        if (known.has(statement)) continue;
        stored.push(await deps.repo.create({ orgId: ctx.orgId, targetId, statement, declaredBy: 'manifest', nowIso }));
        known.add(statement);
      }
      return stored;
    },

    async declare(ctx, targetId, statement) {
      await requireTarget(ctx.orgId, targetId);
      const existing = await deps.repo.listByTarget(ctx.orgId, targetId);
      if (existing.some((inv) => inv.statement === statement)) {
        throw new ConflictError('This invariant is already declared for the target');
      }
      return deps.repo.create({ orgId: ctx.orgId, targetId, statement, declaredBy: ctx.actorId, nowIso: deps.clock.now().toISOString() });
    },

    async remove(ctx, invariantId) {
      const invariant = await deps.repo.get(ctx.orgId, invariantId);
      // `list` would re-seed it on the next call; the manifest is the source of truth for these.
      if (invariant.declaredBy === 'manifest') throw new ValidationError('Remove this invariant from antflow.target.json and resync the target');
      await deps.repo.remove(ctx.orgId, invariantId);
    },
  };
}
