import type { RequestContext } from '../../core/context';
import type { AuditRepository } from '../../core/auditRepository';
import { NotFoundError } from '../../core/errors';
import type { Clock } from '../../core/security';
import { rulesOfEngagementSchema } from '../../contracts/rulesOfEngagement';
import type { SecurityTargetsRepository } from './targets.repository';
import type { RulesOfEngagementRepository, StoredRulesOfEngagement } from './rulesOfEngagement.repository';

/** Design §10 row 2: engineer-owned rules of engagement per target; every change is audited. */
export interface RulesOfEngagementService {
  get(ctx: RequestContext, targetId: string): Promise<StoredRulesOfEngagement>;
  put(ctx: RequestContext, targetId: string, input: unknown): Promise<StoredRulesOfEngagement>;
}

export function createRulesOfEngagementService(deps: {
  repo: RulesOfEngagementRepository;
  targets: Pick<SecurityTargetsRepository, 'getByTargetId'>;
  audits: Pick<AuditRepository, 'append'>;
  clock: Clock;
}): RulesOfEngagementService {
  async function ensureTarget(ctx: RequestContext, targetId: string): Promise<void> {
    if (!(await deps.targets.getByTargetId(ctx.orgId, targetId))) throw new NotFoundError(`Target '${targetId}' not found`);
  }
  return {
    async get(ctx, targetId) {
      await ensureTarget(ctx, targetId);
      return deps.repo.get(ctx.orgId, targetId);
    },
    async put(ctx, targetId, input) {
      await ensureTarget(ctx, targetId);
      const rules = rulesOfEngagementSchema.parse(input);
      const before = await deps.repo.get(ctx.orgId, targetId);
      const stored = await deps.repo.put(ctx.orgId, targetId, rules, ctx.actorId, deps.clock.now().toISOString());
      await deps.audits.append(ctx, {
        action: 'target.rules_of_engagement_updated',
        targetType: 'security_target',
        targetId,
        outcome: 'success',
        // Env var names only; no credential value ever lives in the rules.
        evidence: { before: before.rules, after: rules },
      });
      return stored;
    },
  };
}
