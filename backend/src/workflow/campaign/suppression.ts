import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { RequestContext } from '../../core/context';
import { NotFoundError, ValidationError } from '../../core/errors';
import type { Clock } from '../../core/security';
import type { FindingCandidate } from '../../contracts/campaign';
import { routeMatches } from '../../contracts/rulesOfEngagement';
import type { DatabaseClient } from '../../db/client';
import { suppressionRules } from '../../db/schema';
import type { TargetArchitectureProfileStore } from '../../platform/targets/architectureMemory';
import { MAX_TARGET_NOTES } from './skillImprovement.service';

/**
 * Design §10 row 1 / plan 6.8: an engineer's false-positive verdict proposes a suppression rule
 * (target + vulnerability class + optional method/route). It does nothing until a SECOND person
 * activates it (activation request, §10.1). An active rule makes the campaign reject a matching
 * candidate before any judge session, with the rule id as the reason, so the same false positive
 * stops costing quota. Rules are narrow by construction: never wider than one target and one class.
 */

export const suppressionStatusSchema = z.enum(['proposed', 'active', 'rejected', 'revoked']);
export type SuppressionStatus = z.infer<typeof suppressionStatusSchema>;

export interface SuppressionRule {
  id: string;
  targetId: string;
  vulnClass: string;
  method: string | null;
  pathPattern: string | null;
  reason: string;
  sourceIncidentId: string | null;
  proposedBy: string;
  status: SuppressionStatus;
  createdAt: string;
  activatedAt: string | null;
}

const ID_SEGMENT = /^(?:\d+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9a-f]{24}|[A-Za-z0-9_-]{20,})$/i;

/** `/wallets/123/tx/9f1c…` -> `/wallets/:id/tx/:id`: a rule names the route, not one object. */
export function routePatternFromPath(path: string): string {
  const bare = path.split('?')[0]!.split('#')[0]!;
  return bare
    .split('/')
    .map((segment) => (ID_SEGMENT.test(segment) ? ':id' : segment.replace(/[^A-Za-z0-9._~-]/g, '')))
    .join('/') || '/';
}

/** Pure: does this ACTIVE rule cover the candidate? Same target, same class, and route if given. */
export function suppressionMatches(rule: SuppressionRule, candidate: Pick<FindingCandidate, 'vulnClass' | 'exploit' | 'entryService'>, campaignTargetId: string): boolean {
  if (rule.status !== 'active') return false;
  if ((candidate.entryService ?? campaignTargetId) !== rule.targetId) return false;
  if (rule.vulnClass.toLowerCase() !== candidate.vulnClass.toLowerCase()) return false;
  if (!rule.pathPattern) return true;
  const pattern = `${rule.method ? `${rule.method} ` : ''}${rule.pathPattern}`;
  return candidate.exploit.requests.some((r) => (r.service ?? null) === null && routeMatches(pattern, r.method, r.path));
}

export interface SuppressionService {
  propose(
    ctx: RequestContext,
    input: { targetId: string; vulnClass: string; method: string | null; pathPattern: string | null; reason: string; sourceIncidentId: string | null },
  ): Promise<SuppressionRule>;
  list(ctx: RequestContext, filter?: { targetId?: string; status?: SuppressionStatus }): Promise<SuppressionRule[]>;
  get(ctx: RequestContext, id: string): Promise<SuppressionRule>;
  setStatus(ctx: RequestContext, id: string, status: Exclude<SuppressionStatus, 'proposed'>): Promise<SuppressionRule>;
  /** The active rule covering a candidate, if any (campaign runner hook). */
  matchFor(orgId: string, campaignTargetId: string, candidate: FindingCandidate): Promise<SuppressionRule | null>;
}

const ALLOWED: Record<SuppressionStatus, readonly SuppressionStatus[]> = {
  proposed: ['active', 'rejected'],
  active: ['revoked'],
  rejected: [],
  revoked: [],
};

type Row = typeof suppressionRules.$inferSelect;
const toRule = (row: Row): SuppressionRule => ({
  id: row.id,
  targetId: row.targetId,
  vulnClass: row.vulnClass,
  method: row.method,
  pathPattern: row.pathPattern,
  reason: row.reason,
  sourceIncidentId: row.sourceIncidentId,
  proposedBy: row.proposedBy,
  status: suppressionStatusSchema.catch('revoked').parse(row.status),
  createdAt: row.createdAt,
  activatedAt: row.activatedAt,
});

export function createSuppressionService(deps: { dbClient: DatabaseClient; clock: Clock }): SuppressionService {
  const db = deps.dbClient.db;
  async function load(orgId: string, id: string): Promise<SuppressionRule> {
    const row = await db.select().from(suppressionRules).where(and(eq(suppressionRules.orgId, orgId), eq(suppressionRules.id, id))).get();
    if (!row) throw new NotFoundError(`Suppression rule '${id}' not found`);
    return toRule(row);
  }
  return {
    async propose(ctx, input) {
      const rule: SuppressionRule = {
        id: `sup_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
        targetId: input.targetId,
        vulnClass: input.vulnClass.slice(0, 80),
        method: input.method ? input.method.toUpperCase().slice(0, 10) : null,
        pathPattern: input.pathPattern ? input.pathPattern.slice(0, 300) : null,
        reason: input.reason.slice(0, 1000),
        sourceIncidentId: input.sourceIncidentId,
        proposedBy: ctx.actorId,
        status: 'proposed',
        createdAt: deps.clock.now().toISOString(),
        activatedAt: null,
      };
      await db.insert(suppressionRules).values({ ...rule, orgId: ctx.orgId });
      return rule;
    },
    async list(ctx, filter = {}) {
      const where = [eq(suppressionRules.orgId, ctx.orgId)];
      if (filter.targetId) where.push(eq(suppressionRules.targetId, filter.targetId));
      if (filter.status) where.push(eq(suppressionRules.status, filter.status));
      return (await db.select().from(suppressionRules).where(and(...where)).orderBy(desc(suppressionRules.createdAt)).limit(200).all()).map(toRule);
    },
    get: (ctx, id) => load(ctx.orgId, id),
    async setStatus(ctx, id, status) {
      const rule = await load(ctx.orgId, id);
      if (!ALLOWED[rule.status].includes(status)) throw new ValidationError(`Suppression rule ${id} cannot go ${rule.status} -> ${status}`);
      const nowIso = deps.clock.now().toISOString();
      await db
        .update(suppressionRules)
        .set({ status, ...(status === 'active' ? { activatedAt: nowIso } : {}) })
        .where(and(eq(suppressionRules.orgId, ctx.orgId), eq(suppressionRules.id, id)));
      return load(ctx.orgId, id);
    },
    async matchFor(orgId, campaignTargetId, candidate) {
      const targetId = candidate.entryService ?? campaignTargetId;
      const rows = await db
        .select()
        .from(suppressionRules)
        .where(and(eq(suppressionRules.orgId, orgId), eq(suppressionRules.targetId, targetId), eq(suppressionRules.status, 'active')))
        .all();
      return rows.map(toRule).find((rule) => suppressionMatches(rule, candidate, campaignTargetId)) ?? null;
    },
  };
}

/**
 * Plan 6.8: what a false-positive verdict leaves behind. A narrow rule PROPOSAL (target + class +
 * the winning exploit's first route, id segments normalized) waiting for a second person, and a
 * redacted counterexample note in the target's architecture memory so later campaigns see it as
 * context. Neither changes any guardrail; the rule does nothing until activated.
 */
export interface FalsePositiveInput {
  incidentId: string;
  targetId: string;
  vulnClass: string;
  findingTitle: string;
  firstRequest: { method: string; path: string; service?: string | undefined } | null;
  note: string | null;
}

export function suppressionProposalFromFalsePositive(input: FalsePositiveInput): {
  targetId: string;
  vulnClass: string;
  method: string | null;
  pathPattern: string | null;
  reason: string;
  sourceIncidentId: string;
} {
  const request = input.firstRequest;
  return {
    targetId: request?.service ?? input.targetId,
    vulnClass: input.vulnClass,
    method: request ? request.method.toUpperCase() : null,
    pathPattern: request ? routePatternFromPath(request.path) : null,
    reason: `False positive on incident ${input.incidentId}${input.note ? `: ${input.note}` : ''}`,
    sourceIncidentId: input.incidentId,
  };
}

export function createFalsePositiveHandler(deps: {
  suppressions: Pick<SuppressionService, 'propose'>;
  activation: { propose(ctx: RequestContext, input: { subjectKind: 'suppression_rule'; subjectId: string; proposedBy: string; proposedByKind: 'human' }): Promise<unknown> };
  architectureMemory: Pick<TargetArchitectureProfileStore, 'getLatestForTarget' | 'put'>;
  redact: (orgId: string, text: string) => Promise<string>;
}): (ctx: RequestContext, input: FalsePositiveInput) => Promise<{ ruleId: string }> {
  return async (ctx, input) => {
    const proposal = suppressionProposalFromFalsePositive(input);
    const rule = await deps.suppressions.propose(ctx, { ...proposal, reason: await deps.redact(ctx.orgId, proposal.reason) });
    await deps.activation.propose(ctx, { subjectKind: 'suppression_rule', subjectId: rule.id, proposedBy: ctx.actorId, proposedByKind: 'human' });
    const profile = deps.architectureMemory.getLatestForTarget({ orgId: ctx.orgId, targetId: proposal.targetId });
    if (profile) {
      const route = proposal.pathPattern ? ` on ${proposal.method ?? ''} ${proposal.pathPattern}`.replace(/\s+/g, ' ') : '';
      const note = await deps.redact(
        ctx.orgId,
        `Counterexample: a "${input.findingTitle}" (${input.vulnClass}) claim${route} was marked a false positive by an engineer${input.note ? ` (${input.note})` : ''}.`.slice(0, 300),
      );
      if (!profile.verifiedNotes.includes(note)) {
        deps.architectureMemory.put({ ...profile, verifiedNotes: [...profile.verifiedNotes, note].slice(-MAX_TARGET_NOTES) });
      }
    }
    return { ruleId: rule.id };
  };
}
