import type { DatabaseClient } from '../../db/client';
import type { Clock } from '../../core/security';
import { ForbiddenError, NotFoundError, ValidationError } from '../../core/errors';
import type { RequestContext } from '../../repositories/types';
import type { AuditRepository } from '../../repositories/auditRepository';
import type { OrganizationRepository } from '../../repositories/organizationRepository';
import type { SecurityTargetsRepository } from '../incidents/securityTargets.repository';
import { assertPolicyTransition } from '../incidents/incidents.stateMachine';
import { createSecretRedactor } from '../security-engine/guardrails/secretRedactor';
import type { PoliciesRepository } from './policies.repository';
import { createRemediationPolicySchema, listPoliciesQuerySchema, revokeRemediationPolicySchema } from './policies.schemas';

export function createPoliciesService(deps: {
  dbClient: DatabaseClient; repo: PoliciesRepository; targets: SecurityTargetsRepository;
  organizations: OrganizationRepository; audits: AuditRepository; clock: Clock;
}) {
  const { dbClient, repo, targets, organizations, audits, clock } = deps;
  async function requireSigner(ctx: RequestContext) {
    const principal = await organizations.getPrincipalById(ctx.orgId, ctx.actorId);
    if (!principal || principal.isActive === false || !principal.roles.includes('org_admin')) {
      throw new ForbiddenError('Only an organization admin (org_admin) may manage remediation policies');
    }
  }
  return {
    async signPolicy(ctx: RequestContext, raw: unknown) {
      const input = createRemediationPolicySchema.parse(raw);
      return dbClient.withTransaction(async () => {
        await requireSigner(ctx);
        const target = await targets.getByTargetId(ctx.orgId, input.targetId);
        if (!target) throw new NotFoundError('Target not found');
        if (target.githubRepo !== input.githubRepo) throw new ValidationError('Policy repository must match the registered target');
        const nowIso = clock.now().toISOString();
        if (Date.parse(input.expiresAt) <= Date.parse(nowIso)) throw new ValidationError('Policy expiry must be in the future');
        const policy = await repo.create(ctx, { ...input, expiresAt: new Date(input.expiresAt).toISOString() }, nowIso);
        await audits.append(ctx, { action: 'policy.remediation.signed', targetType: 'remediation_policy', targetId: policy.id, outcome: 'success', evidence: { targetId: input.targetId, githubRepo: input.githubRepo, level2Enabled: input.level2Enabled, containmentActions: input.containmentActions, confirmWindowMinutes: input.confirmWindowMinutes } });
        return policy;
      });
    },
    async revokePolicy(ctx: RequestContext, id: string, reason?: string) {
      const input = revokeRemediationPolicySchema.parse({ reason });
      return dbClient.withTransaction(async () => {
        await requireSigner(ctx);
        const policy = await repo.findById(ctx.orgId, id);
        if (!policy) throw new NotFoundError('Policy not found');
        assertPolicyTransition(policy.status, 'revoked');
        await repo.revoke(ctx, id, clock.now().toISOString());
        await audits.append(ctx, { action: 'policy.remediation.revoked', targetType: 'remediation_policy', targetId: id, outcome: 'success', evidence: { reason: createSecretRedactor().redact(input.reason ?? '') } });
        return (await repo.findById(ctx.orgId, id))!;
      });
    },
    async listPolicies(ctx: RequestContext, filters: unknown = {}) {
      const parsed = listPoliciesQuerySchema.parse(filters);
      return dbClient.withTransaction(async () => {
        // Expiry is time-based; record it lazily so status filters and the UI agree with the gate.
        for (const id of await repo.expireStale(ctx.orgId, clock.now().toISOString())) {
          await audits.append(ctx, { action: 'policy.remediation.expired', targetType: 'remediation_policy', targetId: id, outcome: 'success', evidence: { policyId: id } });
        }
        return repo.listByOrg(ctx.orgId, parsed);
      });
    },
    async getActivePolicy(ctx: RequestContext, targetId: string, githubRepo: string, nowIso: string) { return repo.findActiveForRepo(ctx.orgId, targetId, githubRepo, nowIso); },
  };
}
export type PoliciesService = ReturnType<typeof createPoliciesService>;
