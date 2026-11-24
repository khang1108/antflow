import { randomUUID, createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { approvalRequests, workSessions } from '../../db/schema';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../core/errors';
import type { Clock } from '../../core/security';
import type { RequestContext } from '../../repositories/types';
import type { AuditRepository } from '../../repositories/auditRepository';
import type { OrganizationRepository } from '../../repositories/organizationRepository';
import type { GatewayControl } from '../../gateway/gatewayControl';
import type { IncidentService, NotificationOutboxWriter } from '../incidents/incidents.service';
import type { PoliciesRepository } from '../policies/policies.repository';
import { createSecretRedactor } from '../security-engine/guardrails/secretRedactor';
import type { ContainmentAction, DetectionRule, GatewayRule } from '../security-engine/contracts/incident';
import type { ContainmentRepository } from './containment.repository';

/** Upper bound for any containment, even under a longer-lived policy. */
export const MAX_CONTAINMENT_MS = 7 * 24 * 60 * 60_000;
/** A containment waiting for a human decision lapses after this. */
export const CONTAINMENT_APPROVAL_TTL_MS = 24 * 60 * 60_000;
export const CONTAINMENT_APPROVAL_SCOPE = 'gateway_containment';

export interface ContainmentView {
  actions: ContainmentAction[];
  detectionRules: DetectionRule[];
}

export interface ContainmentServiceDeps {
  dbClient: DatabaseClient;
  repo: ContainmentRepository;
  policies: PoliciesRepository;
  incidents: IncidentService;
  organizations: OrganizationRepository;
  audits: AuditRepository;
  clock: Clock;
  gateway: GatewayControl;
  outbox?: NotificationOutboxWriter;
}

export function containmentFingerprint(incidentId: string, rule: GatewayRule): string {
  return createHash('sha256').update(`containment\u0000${incidentId}\u0000${rule.id}\u0000${JSON.stringify(rule)}`).digest('hex');
}

/**
 * Level-1 autonomy: deterministic block rules on the Shield Gateway. Rollback never lifts
 * containment (spec §3.4 v6.0): only a resolved incident or an org_admin may lift it.
 */
export function createContainmentService(deps: ContainmentServiceDeps) {
  const { dbClient, repo, policies, incidents, organizations, audits, clock, gateway } = deps;
  const redactor = createSecretRedactor();
  const pendingHits = new Map<string, { orgId: string; targetId: string; ruleId: string; hits: number; lastHitAt: string }>();

  /** Gateway rules for a target = union of its active containment rules (deduplicated by id). */
  async function syncTarget(orgId: string, targetId: string) {
    const active = await repo.listActiveByTarget(orgId, targetId);
    const byId = new Map(active.map((a) => [a.rule.id, a.rule]));
    gateway.setRules(orgId, targetId, [...byId.values()]);
  }

  async function isOrgAdmin(ctx: RequestContext) {
    const principal = await organizations.getPrincipalById(ctx.orgId, ctx.actorId);
    return Boolean(principal && principal.isActive !== false && principal.roles.includes('org_admin'));
  }

  async function refreshIncidentMode(ctx: RequestContext, incidentId: string, note: string) {
    const actions = await repo.listByIncident(ctx.orgId, incidentId);
    const active = actions.find((a) => a.status === 'active');
    const latest = actions[0];
    const mode = active ? 'active' : latest?.status === 'expired' ? 'expired' : latest?.status === 'lifted' ? 'lifted' : 'none';
    await incidents.patchDetail(ctx, incidentId, { containmentMode: mode, containmentNote: note.slice(0, 500) });
  }

  async function notify(ctx: RequestContext, incidentId: string, eventKind: 'containment_activated' | 'containment_expiring', summary: string) {
    if (!deps.outbox) return;
    const { incident } = await incidents.get(ctx, incidentId);
    await deps.outbox.enqueue(ctx, {
      incidentId, targetId: incident.targetId, eventKind, severity: incident.severity ?? 'HIGH', title: incident.title, summary,
    });
  }

  async function markActive(ctx: RequestContext, action: ContainmentAction) {
    await syncTarget(ctx.orgId, action.targetId);
    await repo.createDetectionRule(ctx.orgId, { incidentId: action.incidentId, targetId: action.targetId, rule: action.rule, nowIso: clock.now().toISOString() });
    await incidents.emitEvent(ctx, action.incidentId, 'CONTAINMENT_ACTIVATED', {
      actionId: action.id, ruleId: action.rule.id, path: action.rule.path, expiresAt: action.expiresAt, policyId: action.policyId,
    });
    await incidents.emitEvent(ctx, action.incidentId, 'DETECTION_RULE_CREATED', { ruleId: action.rule.id, path: action.rule.path });
    await refreshIncidentMode(ctx, action.incidentId, `Containment active: ${action.rule.description}`);
    await notify(ctx, action.incidentId, 'containment_activated', `Gateway blocks ${action.rule.path} until ${action.expiresAt}`);
  }

  const service = {
    syncTarget,

    /**
     * Arms a block rule for the incident. Auto-activates only when an active policy for the target
     * lists `block_signature` in its containment playbook; otherwise opens an ApprovalRequest and
     * leaves the action `pending_approval`. Idempotent per (incident, rule id).
     */
    async activate(ctx: RequestContext, input: { incidentId: string; rule: GatewayRule }): Promise<ContainmentAction> {
      const result = await dbClient.withTransaction(async () => {
        const { incident } = await incidents.get(ctx, input.incidentId);
        const existing = (await repo.listByIncident(ctx.orgId, incident.id))
          .find((a) => a.rule.id === input.rule.id && (a.status === 'active' || a.status === 'pending_approval'));
        if (existing) return { action: existing, fresh: false };

        const now = clock.now();
        const nowIso = now.toISOString();
        const policy = await policies.findActiveForTarget(ctx.orgId, incident.targetId, nowIso);
        if (policy?.containmentActions.includes(input.rule.kind)) {
          const expiresAt = new Date(Math.min(Date.parse(policy.expiresAt), now.getTime() + MAX_CONTAINMENT_MS)).toISOString();
          const action = await repo.create(ctx.orgId, {
            incidentId: incident.id, targetId: incident.targetId, status: 'active', rule: input.rule,
            policyId: policy.id, approvalRequestId: null, expiresAt, nowIso,
          });
          await audits.append(ctx, {
            action: 'containment.activated', targetType: 'containment_action', targetId: action.id, outcome: 'success',
            evidence: { incidentId: incident.id, ruleId: input.rule.id, policyId: policy.id, expiresAt, mode: 'policy' },
          });
          return { action, fresh: true };
        }

        const session = await dbClient.db.select().from(workSessions)
          .where(and(eq(workSessions.orgId, ctx.orgId), eq(workSessions.id, incident.sessionId))).get();
        if (!session) throw new NotFoundError('Incident session not found');
        const approvalId = `apr_${randomUUID()}`;
        const expiresAt = new Date(now.getTime() + CONTAINMENT_APPROVAL_TTL_MS).toISOString();
        await dbClient.db.insert(approvalRequests).values({
          id: approvalId, orgId: ctx.orgId, sessionId: session.id, workerId: session.workerId,
          actionFingerprint: containmentFingerprint(incident.id, input.rule),
          subject: 'Activate gateway containment',
          resource: JSON.stringify({ incidentId: incident.id, targetId: incident.targetId, ruleId: input.rule.id, path: input.rule.path }),
          scope: CONTAINMENT_APPROVAL_SCOPE, policyVersion: 'P3-v1', status: 'pending',
          decisionReason: policy ? 'Active policy playbook does not allow block_signature' : 'No active policy for this target',
          createdAt: nowIso, expiresAt,
        });
        const action = await repo.create(ctx.orgId, {
          incidentId: incident.id, targetId: incident.targetId, status: 'pending_approval', rule: input.rule,
          policyId: policy?.id ?? null, approvalRequestId: approvalId, expiresAt, nowIso,
        });
        await audits.append(ctx, {
          action: 'containment.approval_requested', targetType: 'containment_action', targetId: action.id, outcome: 'success',
          evidence: { incidentId: incident.id, ruleId: input.rule.id, approvalRequestId: approvalId },
        });
        return { action, fresh: true };
      });
      if (!result.fresh) return result.action;
      if (result.action.status === 'active') {
        await markActive(ctx, result.action);
      } else {
        await refreshIncidentMode(ctx, result.action.incidentId, 'Containment proposed; waiting for org_admin approval');
      }
      return result.action;
    },

    /** org_admin or the accountable human decides a pending containment. */
    async decide(ctx: RequestContext, actionId: string, decision: 'approved' | 'rejected', note?: string): Promise<ContainmentAction> {
      const outcome = await dbClient.withTransaction(async () => {
        const action = await repo.findById(ctx.orgId, actionId);
        if (!action) throw new NotFoundError('Containment action not found');
        if (action.status !== 'pending_approval' || !action.approvalRequestId) throw new ConflictError('Containment is not waiting for approval');
        const { incident } = await incidents.get(ctx, action.incidentId);
        if (ctx.actorId !== incident.accountableHumanId && !(await isOrgAdmin(ctx))) {
          throw new ForbiddenError('Only an organization admin (org_admin) or the accountable human may decide containment');
        }
        const approval = await dbClient.db.select().from(approvalRequests)
          .where(and(eq(approvalRequests.orgId, ctx.orgId), eq(approvalRequests.id, action.approvalRequestId))).get();
        if (!approval || approval.status !== 'pending') throw new ConflictError('Approval is no longer pending');
        if (approval.actionFingerprint !== containmentFingerprint(action.incidentId, action.rule)) throw new ConflictError('Approval action changed');
        const now = clock.now();
        const nowIso = now.toISOString();
        if (Date.parse(approval.expiresAt) <= now.getTime()) throw new ConflictError('Approval expired');
        const reason = redactor.redact(note ?? '').slice(0, 500);
        if (decision === 'rejected') {
          await dbClient.db.update(approvalRequests).set({ status: 'rejected', decidedAt: nowIso, decisionByPrincipalId: ctx.actorId, decisionReason: reason })
            .where(and(eq(approvalRequests.orgId, ctx.orgId), eq(approvalRequests.id, approval.id), eq(approvalRequests.status, 'pending')));
          const lifted = await repo.updateStatus(ctx.orgId, action.id, ['pending_approval'], {
            status: 'lifted', liftedAt: nowIso, liftedBy: ctx.actorId, liftReason: `Approval rejected${reason ? `: ${reason}` : ''}`, nowIso,
          });
          if (!lifted) throw new ConflictError('Containment changed concurrently');
          await audits.append(ctx, { action: 'containment.rejected', targetType: 'containment_action', targetId: action.id, outcome: 'success', evidence: { approvalRequestId: approval.id } });
          return { action: lifted, activated: false };
        }
        // approved -> consumed in one step: the approval is single-use for this exact rule.
        await dbClient.db.update(approvalRequests).set({ status: 'consumed', decidedAt: nowIso, consumedAt: nowIso, decisionByPrincipalId: ctx.actorId, decisionReason: reason })
          .where(and(eq(approvalRequests.orgId, ctx.orgId), eq(approvalRequests.id, approval.id), eq(approvalRequests.status, 'pending')));
        const active = await repo.updateStatus(ctx.orgId, action.id, ['pending_approval'], {
          status: 'active', activatedAt: nowIso, expiresAt: new Date(now.getTime() + MAX_CONTAINMENT_MS).toISOString(), nowIso,
        });
        if (!active) throw new ConflictError('Containment changed concurrently');
        await audits.append(ctx, {
          action: 'containment.activated', targetType: 'containment_action', targetId: action.id, outcome: 'success',
          evidence: { incidentId: action.incidentId, ruleId: action.rule.id, approvalRequestId: approval.id, expiresAt: active.expiresAt, mode: 'approval' },
        });
        return { action: active, activated: true };
      });
      if (outcome.activated) await markActive(ctx, outcome.action);
      else await refreshIncidentMode(ctx, outcome.action.incidentId, 'Containment rejected by a human');
      return outcome.action;
    },

    /**
     * P-3: lifts only when the incident is resolved or the actor is an org_admin. Control-plane
     * actors (e.g. the Rollout Controller on rollback) are neither, so they can never lift.
     */
    async lift(ctx: RequestContext, actionId: string, reason: string): Promise<ContainmentAction> {
      const lifted = await dbClient.withTransaction(async () => {
        const action = await repo.findById(ctx.orgId, actionId);
        if (!action) throw new NotFoundError('Containment action not found');
        if (action.status !== 'active') throw new ConflictError(`Containment is ${action.status}, not active`);
        const { incident } = await incidents.get(ctx, action.incidentId);
        if (incident.status !== 'resolved' && !(await isOrgAdmin(ctx))) {
          throw new ForbiddenError('Containment can only be lifted once the incident is resolved or by an org_admin');
        }
        const trimmed = redactor.redact(reason.trim()).slice(0, 500);
        if (trimmed.length === 0) throw new ValidationError('A lift reason is required');
        const nowIso = clock.now().toISOString();
        const updated = await repo.updateStatus(ctx.orgId, action.id, ['active'], { status: 'lifted', liftedAt: nowIso, liftedBy: ctx.actorId, liftReason: trimmed, nowIso });
        if (!updated) throw new ConflictError('Containment changed concurrently');
        await audits.append(ctx, {
          action: 'containment.lifted', targetType: 'containment_action', targetId: action.id, outcome: 'success',
          evidence: { incidentId: action.incidentId, ruleId: action.rule.id, incidentStatus: incident.status, reason: trimmed },
        });
        return updated;
      });
      await syncTarget(ctx.orgId, lifted.targetId);
      await incidents.emitEvent(ctx, lifted.incidentId, 'CONTAINMENT_LIFTED', { actionId: lifted.id, ruleId: lifted.rule.id, reason: lifted.liftReason });
      await refreshIncidentMode(ctx, lifted.incidentId, `Containment lifted: ${lifted.liftReason ?? ''}`);
      return lifted;
    },

    /** PR merged -> incident resolved -> lift every active containment of the incident. */
    async liftForResolvedIncident(ctx: RequestContext, incidentId: string) {
      for (const action of await repo.listByIncident(ctx.orgId, incidentId)) {
        if (action.status === 'active') await service.lift(ctx, action.id, 'Fix merged; incident resolved');
      }
    },

    async expireDue(nowIso: string): Promise<number> {
      let expired = 0;
      for (const action of await repo.listDue(nowIso)) {
        const ctx: RequestContext = { orgId: action.orgId, actorId: 'system:containment-expiry', correlationId: `containment_expiry_${action.id}` };
        const updated = await repo.updateStatus(action.orgId, action.id, ['active', 'pending_approval'], { status: 'expired', nowIso });
        if (!updated) continue;
        expired += 1;
        if (action.approvalRequestId && action.status === 'pending_approval') {
          await dbClient.db.update(approvalRequests).set({ status: 'expired', decidedAt: nowIso, decisionReason: 'Containment approval expired' })
            .where(and(eq(approvalRequests.orgId, action.orgId), eq(approvalRequests.id, action.approvalRequestId), eq(approvalRequests.status, 'pending')));
        }
        await audits.append(ctx, { action: 'containment.expired', targetType: 'containment_action', targetId: action.id, outcome: 'success', evidence: { incidentId: action.incidentId, ruleId: action.rule.id } });
        await syncTarget(action.orgId, action.targetId);
        await incidents.emitEvent(ctx, action.incidentId, 'CONTAINMENT_EXPIRED', { actionId: action.id, ruleId: action.rule.id });
        await refreshIncidentMode(ctx, action.incidentId, 'Containment expired');
      }
      return expired;
    },

    async getForIncident(ctx: RequestContext, incidentId: string): Promise<ContainmentView> {
      await incidents.get(ctx, incidentId);
      return { actions: await repo.listByIncident(ctx.orgId, incidentId), detectionRules: await repo.listDetectionRules(ctx.orgId, incidentId) };
    },

    /** Boot: re-arm the in-memory gateway from persisted active containments. */
    async restore() {
      const targets = new Set((await repo.listAllActive()).map((a) => `${a.orgId}\u0000${a.targetId}`));
      for (const key of targets) {
        const [orgId = '', targetId = ''] = key.split('\u0000');
        await syncTarget(orgId, targetId);
      }
    },

    /** Gateway hook (synchronous, hot path): counted in memory, flushed by the containment job. */
    recordHit(input: { orgId: string; targetId: string; ruleId: string; atIso: string }) {
      const key = `${input.orgId}\u0000${input.targetId}\u0000${input.ruleId}`;
      const entry = pendingHits.get(key);
      if (entry) {
        entry.hits += 1;
        entry.lastHitAt = input.atIso;
      } else {
        pendingHits.set(key, { orgId: input.orgId, targetId: input.targetId, ruleId: input.ruleId, hits: 1, lastHitAt: input.atIso });
      }
    },

    async flushHits() {
      const batch = [...pendingHits.values()];
      pendingHits.clear();
      for (const entry of batch) await repo.addHits(entry.orgId, entry.targetId, entry.ruleId, entry.hits, entry.lastHitAt);
    },
  };
  return service;
}
export type ContainmentService = ReturnType<typeof createContainmentService>;
