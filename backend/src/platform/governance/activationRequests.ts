import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { AuditRepository } from '../../core/auditRepository';
import type { RequestContext } from '../../core/context';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../core/errors';
import type { Clock } from '../../core/security';
import type { DatabaseClient } from '../../db/client';
import { activationRequests } from '../../db/schema';

/**
 * Design §10.1 four-eyes activation: a playbook version, skill version or suppression rule becomes
 * active only when a SECOND person approves it. Lifecycle mirrors an ApprovalRequest:
 * pending -> approved | rejected | expired, and approved -> consumed in the same step (the activator
 * runs once; a request is single-use). The proposer can never approve. Every transition is an
 * AuditEvent.
 */

export const activationSubjectKindSchema = z.enum(['playbook_version', 'skill_version', 'suppression_rule']);
export type ActivationSubjectKind = z.infer<typeof activationSubjectKindSchema>;
export const activationStatusSchema = z.enum(['pending', 'approved', 'rejected', 'expired', 'consumed']);
export type ActivationStatus = z.infer<typeof activationStatusSchema>;

export const ACTIVATION_TRANSITIONS: Record<ActivationStatus, readonly ActivationStatus[]> = {
  pending: ['approved', 'rejected', 'expired'],
  approved: ['consumed'],
  rejected: [],
  expired: [],
  consumed: [],
};

export const ACTIVATION_TTL_MS = 14 * 24 * 60 * 60_000;

export const decideActivationBodySchema = z
  .object({ decision: z.enum(['approved', 'rejected']), note: z.string().trim().max(1000).optional() })
  .strict();

export interface ActivationRequest {
  id: string;
  subjectKind: ActivationSubjectKind;
  subjectId: string;
  proposedBy: string;
  proposedByKind: 'human' | 'agent';
  status: ActivationStatus;
  decidedBy: string | null;
  decisionNote: string | null;
  expiresAt: string;
  decidedAt: string | null;
  consumedAt: string | null;
  createdAt: string;
}

/** Pure: may `deciderId` decide this request? Returns the refusal reason, or null. */
export function fourEyesViolation(request: Pick<ActivationRequest, 'proposedBy' | 'proposedByKind' | 'status'>, deciderId: string): string | null {
  if (request.status !== 'pending') return `The request is ${request.status}, not pending`;
  if (request.proposedByKind === 'human' && request.proposedBy === deciderId) {
    return 'Four-eyes rule: the person who proposed this cannot approve or reject it';
  }
  return null;
}

/** Runs the actual activation of a subject (or its rejection). Throwing leaves the request pending. */
export type ActivationHandler = {
  activate(ctx: RequestContext, subjectId: string): Promise<void>;
  reject?(ctx: RequestContext, subjectId: string): Promise<void>;
};

export interface ActivationRequestService {
  propose(
    ctx: RequestContext,
    input: { subjectKind: ActivationSubjectKind; subjectId: string; proposedBy: string; proposedByKind: 'human' | 'agent' },
  ): Promise<ActivationRequest>;
  list(ctx: RequestContext, filter?: { status?: ActivationStatus; subjectKind?: ActivationSubjectKind }): Promise<ActivationRequest[]>;
  forSubject(ctx: RequestContext, subjectKind: ActivationSubjectKind, subjectId: string): Promise<ActivationRequest | null>;
  decide(ctx: RequestContext, id: string, input: unknown): Promise<ActivationRequest>;
}

type Row = typeof activationRequests.$inferSelect;

function toRecord(row: Row): ActivationRequest {
  return {
    id: row.id,
    subjectKind: activationSubjectKindSchema.parse(row.subjectKind),
    subjectId: row.subjectId,
    proposedBy: row.proposedBy,
    proposedByKind: row.proposedByKind === 'agent' ? 'agent' : 'human',
    status: activationStatusSchema.catch('expired').parse(row.status),
    decidedBy: row.decidedBy,
    decisionNote: row.decisionNote,
    expiresAt: row.expiresAt,
    decidedAt: row.decidedAt,
    consumedAt: row.consumedAt,
    createdAt: row.createdAt,
  };
}

export function createActivationRequestService(deps: {
  dbClient: DatabaseClient;
  audits: Pick<AuditRepository, 'append'>;
  clock: Clock;
  handlers: Partial<Record<ActivationSubjectKind, ActivationHandler>>;
}): ActivationRequestService {
  const db = deps.dbClient.db;

  async function load(orgId: string, id: string): Promise<ActivationRequest> {
    const row = await db.select().from(activationRequests).where(and(eq(activationRequests.orgId, orgId), eq(activationRequests.id, id))).get();
    if (!row) throw new NotFoundError(`Activation request '${id}' not found`);
    return expireIfDue(orgId, toRecord(row));
  }

  async function expireIfDue(orgId: string, record: ActivationRequest): Promise<ActivationRequest> {
    if (record.status !== 'pending' || Date.parse(record.expiresAt) > deps.clock.now().getTime()) return record;
    await db.update(activationRequests).set({ status: 'expired' }).where(and(eq(activationRequests.orgId, orgId), eq(activationRequests.id, record.id)));
    return { ...record, status: 'expired' };
  }

  async function setStatus(ctx: RequestContext, record: ActivationRequest, to: ActivationStatus, patch: Partial<Row>): Promise<void> {
    if (!ACTIVATION_TRANSITIONS[record.status].includes(to)) throw new ValidationError(`Activation request cannot go ${record.status} -> ${to}`);
    await db
      .update(activationRequests)
      .set({ status: to, ...patch })
      .where(and(eq(activationRequests.orgId, ctx.orgId), eq(activationRequests.id, record.id), eq(activationRequests.status, record.status)));
  }

  async function forSubject(ctx: RequestContext, subjectKind: ActivationSubjectKind, subjectId: string): Promise<ActivationRequest | null> {
    const row = await db
      .select()
      .from(activationRequests)
      .where(and(eq(activationRequests.orgId, ctx.orgId), eq(activationRequests.subjectKind, subjectKind), eq(activationRequests.subjectId, subjectId)))
      .orderBy(desc(activationRequests.createdAt))
      .get();
    return row ? expireIfDue(ctx.orgId, toRecord(row)) : null;
  }

  const audit = (ctx: RequestContext, action: string, record: ActivationRequest, evidence: Record<string, unknown> = {}) =>
    deps.audits.append(ctx, {
      action,
      targetType: record.subjectKind,
      targetId: record.subjectId,
      outcome: 'success',
      evidence: { activationRequestId: record.id, proposedBy: record.proposedBy, ...evidence },
    });

  return {
    async propose(ctx, input) {
      const existing = await forSubject(ctx, input.subjectKind, input.subjectId);
      if (existing && existing.status === 'pending') return existing;
      if (existing && existing.status === 'consumed') throw new ConflictError(`${input.subjectKind} ${input.subjectId} is already active`);
      const now = deps.clock.now();
      const record: ActivationRequest = {
        id: `act_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
        subjectKind: input.subjectKind,
        subjectId: input.subjectId,
        proposedBy: input.proposedBy,
        proposedByKind: input.proposedByKind,
        status: 'pending',
        decidedBy: null,
        decisionNote: null,
        expiresAt: new Date(now.getTime() + ACTIVATION_TTL_MS).toISOString(),
        decidedAt: null,
        consumedAt: null,
        createdAt: now.toISOString(),
      };
      await db.insert(activationRequests).values({ ...record, orgId: ctx.orgId });
      await audit(ctx, 'governance.activation_requested', record);
      return record;
    },

    async list(ctx, filter = {}) {
      const where = [eq(activationRequests.orgId, ctx.orgId)];
      if (filter.subjectKind) where.push(eq(activationRequests.subjectKind, filter.subjectKind));
      const rows = await db.select().from(activationRequests).where(and(...where)).orderBy(desc(activationRequests.createdAt)).limit(200).all();
      const records = await Promise.all(rows.map((row) => expireIfDue(ctx.orgId, toRecord(row))));
      return filter.status ? records.filter((r) => r.status === filter.status) : records;
    },

    forSubject,

    async decide(ctx, id, rawInput) {
      const { decision, note } = decideActivationBodySchema.parse(rawInput);
      const record = await load(ctx.orgId, id);
      const violation = fourEyesViolation(record, ctx.actorId);
      if (violation) throw record.status === 'pending' ? new ForbiddenError(violation) : new ValidationError(violation);
      const handler = deps.handlers[record.subjectKind];
      if (!handler) throw new ValidationError(`No activation handler for ${record.subjectKind}`);
      const nowIso = deps.clock.now().toISOString();
      if (decision === 'rejected') {
        await handler.reject?.(ctx, record.subjectId);
        await setStatus(ctx, record, 'rejected', { decidedBy: ctx.actorId, decisionNote: note ?? null, decidedAt: nowIso });
        await audit(ctx, 'governance.activation_rejected', record, { decidedBy: ctx.actorId });
        return load(ctx.orgId, id);
      }
      // Activate first: a failing activator (e.g. a skill whose regression has not passed) leaves
      // the request pending and nothing changes.
      await handler.activate(ctx, record.subjectId);
      await setStatus(ctx, record, 'approved', { decidedBy: ctx.actorId, decisionNote: note ?? null, decidedAt: nowIso });
      await setStatus(ctx, { ...record, status: 'approved' }, 'consumed', { consumedAt: nowIso });
      await audit(ctx, 'governance.activated', record, { decidedBy: ctx.actorId });
      return load(ctx.orgId, id);
    },
  };
}
