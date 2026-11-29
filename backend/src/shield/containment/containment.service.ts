import { z } from 'zod';
import { containmentDeploymentInputSchema, containmentRenewalInputSchema } from '../../contracts/incident';
import { randomUUID, createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { approvalRequests, workSessions } from '../../db/schema';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../core/errors';
import type { Clock } from '../../core/security';
import type { RequestContext } from '../../core/context';
import type { AuditRepository } from '../../core/audit/auditRepository';
import type { OrganizationRepository } from '../../platform/auth/organization.repository';
import type { GatewayControl } from '../gateway/gatewayControl';
import type { IncidentService, NotificationOutboxWriter } from '../../workflow/incident/incidents.service';
import type { PoliciesRepository } from '../../platform/policies/policies.repository';
import { createSecretRedactor } from '../../engine/guardrails/secretRedactor';
import type { ContainmentAction, DetectionRule, GatewayRule } from '../../contracts/incident';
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
  /** Fire-and-forget after a rule goes live (the hunt over stored traffic, spec §3.4). Must not throw. */
  onActivated?: (ctx: RequestContext, action: ContainmentAction) => void;
  /** Fire-and-forget once a rule awaits a human (the Containment Officer review). Must not throw. */
  onProposed?: (ctx: RequestContext, action: ContainmentAction) => void;
}

export function containmentFingerprint(incidentId: string, rule: GatewayRule): string {
  return createHash('sha256').update(`containment\u0000${incidentId}\u0000${rule.id}\u0000${JSON.stringify(rule)}`).digest('hex');
}

/**
 * Level 1: deterministic block rules on the Shield Gateway, proposed by AntFlow and activated only
 * after a human approves. Rollback never lifts
 * containment: only a human org_admin may lift it, after deployment attestation or explicit emergency override.
 */
export function createContainmentService(deps: ContainmentServiceDeps) {
  const { dbClient, repo, policies, incidents, organizations, audits, clock, gateway } = deps;
  const redactor = createSecretRedactor();
  const pendingHits = new Map<string, { orgId: string; targetId: string; ruleId: string; hits: number; lastHitAt: string }>();

  /** Gateway rules for a target = union of its active containment rules (deduplicated by id). */
  async function syncTarget(orgId: string, targetId: string) {
    const active = await repo.listActiveByTarget(orgId, targetId);
    const byId = new Map(active.filter(a => Date.parse(a.expiresAt) > clock.now().getTime()).map((a) => [a.rule.id, a.rule]));
    gateway.setRules(orgId, targetId, [...byId.values()]);
  }

  async function isOrgAdmin(ctx: RequestContext) {
    const principal = await organizations.getPrincipalById(ctx.orgId, ctx.actorId);
    return Boolean(principal && principal.isActive !== false && principal.roles.includes('org_admin'));
  }

  async function refreshIncidentMode(ctx: RequestContext, incidentId: string, note: string) {
    const actions = await repo.listByIncident(ctx.orgId, incidentId);
    const active = actions.find((a) => a.status === 'active' && Date.parse(a.expiresAt) > clock.now().getTime());
    const latest = actions[0];
    const mode = active ? 'active' : latest?.status === 'expired' ? 'expired' : latest?.status === 'lifted' ? 'lifted' : 'none';
    await incidents.patchDetail(ctx, incidentId, { containmentMode: mode, containmentNote: note.slice(0, 500) });
  }

  async function notify(ctx: RequestContext, incidentId: string, eventKind: 'containment_activated' | 'containment_expiring' | 'containment_expired', summary: string, dedupeKey = '') {
    if (!deps.outbox) return;
    const { incident } = await incidents.get(ctx, incidentId);
    await deps.outbox.enqueue(ctx, {
      incidentId, targetId: incident.targetId, eventKind, dedupeKey, severity: incident.severity ?? 'HIGH', title: incident.title, summary,
    });
  }

  async function notifyProposed(ctx: RequestContext, action: ContainmentAction) {
    if (!deps.outbox) return;
    const { incident } = await incidents.get(ctx, action.incidentId);
    await deps.outbox.enqueue(ctx, {
      incidentId: action.incidentId, targetId: action.targetId, eventKind: 'awaiting_approval',
      severity: incident.severity ?? 'HIGH', title: incident.title,
      summary: `Proposed gateway block rule for ${action.rule.path} waits for your approval: ${action.rule.description}`.slice(0, 1000),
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
    deps.onActivated?.(ctx, action);
  }

  const service = {
    syncTarget,

    /**
     * Proposes a block rule for the incident: always opens an ApprovalRequest and leaves the action
     * `pending_approval`. Nothing reaches the gateway until a human approves (fintech: blocking real
     * traffic is a business decision, never an autonomous one). Idempotent per (incident, rule id).
     */
    async activate(ctx: RequestContext, input: { incidentId: string; rule: GatewayRule }): Promise<ContainmentAction> {
      const result = await dbClient.withTransaction(async () => {
        const { incident } = await incidents.get(ctx, input.incidentId);
        const existing = (await repo.listByIncident(ctx.orgId, incident.id))
          .find((a) => a.rule.id === input.rule.id && (a.status === 'active' || a.status === 'pending_approval'));
        if (existing) return { action: existing, fresh: false };

        const now = clock.now();
        const nowIso = now.toISOString();
        // Informational only: no policy can arm containment on its own (human approval always).
        const policy = await policies.findActiveForTarget(ctx.orgId, incident.targetId, nowIso);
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
          decisionReason: null,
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
        await refreshIncidentMode(ctx, result.action.incidentId, 'Containment proposed; waiting for human approval');
        await notifyProposed(ctx, result.action).catch(() => undefined);
        deps.onProposed?.(ctx, result.action);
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
            lifecycle: { deployment: null, history: [{ kind: 'rejected', at: nowIso, actorId: ctx.actorId, note: reason || 'Rejected by a human' }] },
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
          lifecycle: { deployment: null, history: [{ kind: 'activated', at: nowIso, actorId: ctx.actorId, note: reason || 'Human approved blocking this rule' }] },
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

    /** Human-only renewal of the unchanged rule. Expired rules require a new approval. */
    async renew(ctx: RequestContext, actionId: string, input: z.input<typeof containmentRenewalInputSchema>): Promise<ContainmentAction> {
      const body = containmentRenewalInputSchema.parse(input);
      return dbClient.withTransaction(async () => {
        if (!(await isOrgAdmin(ctx))) throw new ForbiddenError('Only an org_admin may renew containment');
        const action = await repo.findById(ctx.orgId, actionId);
        if (!action) throw new NotFoundError('Containment action not found');
        const now = clock.now();
        if (action.status !== 'active' || Date.parse(action.expiresAt) <= now.getTime()) throw new ConflictError('Only unexpired active containment can be renewed');
        const deadline = Date.parse(body.expiresAt);
        if (deadline <= Date.parse(action.expiresAt) || deadline > now.getTime() + MAX_CONTAINMENT_MS) throw new ValidationError('New expiry must extend protection and be within 7 days from now');
        const reason = redactor.redact(body.reason);
        const updated = await repo.updateStatus(ctx.orgId, action.id, ['active'], {
          status: 'active', expiresAt: body.expiresAt, expectedExpiresAt: body.expectedExpiresAt, nowIso: now.toISOString(),
          lifecycle: { deployment: action.deployment, history: [...action.history, {
            kind: 'renewed', at: now.toISOString(), actorId: ctx.actorId,
            note: `${action.expiresAt} → ${body.expiresAt}: ${reason}`,
          }] },
        });
        if (!updated) throw new ConflictError('Containment changed; reload before renewing');
        await audits.append(ctx, { action: 'containment.renewed', targetType: 'containment_action', targetId: action.id, outcome: 'success',
          evidence: { previousExpiresAt: action.expiresAt, expiresAt: body.expiresAt, reason } });
        await refreshIncidentMode(ctx, action.incidentId, `Containment renewed until ${body.expiresAt}`);
        return updated;
      });
    },

    /** Records a human attestation, not an automatic deployment verification. */
    async confirmDeployment(ctx: RequestContext, actionId: string, input: z.input<typeof containmentDeploymentInputSchema>): Promise<ContainmentAction> {
      const body = containmentDeploymentInputSchema.parse(input);
      return dbClient.withTransaction(async () => {
        if (!(await isOrgAdmin(ctx))) throw new ForbiddenError('Only an org_admin may confirm deployment');
        const action = await repo.findById(ctx.orgId, actionId);
        if (!action) throw new NotFoundError('Containment action not found');
        if (action.status !== 'active' || Date.parse(action.expiresAt) <= clock.now().getTime()) throw new ConflictError('Containment is not active');
        const { incident, findings } = await incidents.get(ctx, action.incidentId);
        if (incident.status !== 'resolved' || !findings.some(f => f.status === 'merged') || findings.some(f => f.status !== 'merged' && f.status !== 'rejected')) {
          throw new ConflictError('All applicable fixes must be merged before deployment is confirmed');
        }
        const nowIso = clock.now().toISOString();
        const deployment = { ...body,
          environment: redactor.redact(body.environment), revision: redactor.redact(body.revision),
          evidence: redactor.redact(body.evidence), note: redactor.redact(body.note),
          confirmedBy: ctx.actorId, confirmedAt: nowIso,
        };
        const updated = await repo.updateStatus(ctx.orgId, action.id, ['active'], {
          status: 'active', nowIso,
          lifecycle: { deployment, history: [...action.history, { kind: 'deployment_confirmed', at: nowIso, actorId: ctx.actorId,
            note: `Manual attestation: ${deployment.environment} @ ${deployment.revision}; ${deployment.evidence}`.slice(0, 1500) }] },
        });
        if (!updated) throw new ConflictError('Containment changed concurrently');
        await audits.append(ctx, { action: 'containment.deployment_confirmed', targetType: 'containment_action', targetId: action.id, outcome: 'success',
          evidence: { ...deployment, verification: 'human_attestation' } });
        return updated;
      });
    },

    /** Even a resolved incident requires an active human org_admin to remove protection. */
    async lift(ctx: RequestContext, actionId: string, reason: string, emergency = false): Promise<ContainmentAction> {
      const lifted = await dbClient.withTransaction(async () => {
        const action = await repo.findById(ctx.orgId, actionId);
        if (!action) throw new NotFoundError('Containment action not found');
        if (action.status !== 'active') throw new ConflictError(`Containment is ${action.status}, not active`);
        const { incident } = await incidents.get(ctx, action.incidentId);
        if (!(await isOrgAdmin(ctx))) throw new ForbiddenError('Only an org_admin may lift containment');
        if (Date.parse(action.expiresAt) <= clock.now().getTime()) throw new ConflictError('Containment has expired');
        if (!emergency && !action.deployment) throw new ConflictError('Confirm deployment first, or explicitly use emergency removal');
        const trimmed = redactor.redact(reason.trim()).slice(0, 500);
        if (trimmed.length === 0) throw new ValidationError('A lift reason is required');
        const nowIso = clock.now().toISOString();
        const updated = await repo.updateStatus(ctx.orgId, action.id, ['active'], { status: 'lifted', liftedAt: nowIso, liftedBy: ctx.actorId, liftReason: trimmed, nowIso,
          lifecycle: { deployment: action.deployment, history: [...action.history, { kind: 'lifted', at: nowIso, actorId: ctx.actorId,
            note: `${emergency ? 'Emergency removal' : 'Deployment confirmed; protection removed'}: ${trimmed}` }] } });
        if (!updated) throw new ConflictError('Containment changed concurrently');
        await audits.append(ctx, {
          action: 'containment.lifted', targetType: 'containment_action', targetId: action.id, outcome: 'success',
          evidence: { incidentId: action.incidentId, ruleId: action.rule.id, incidentStatus: incident.status, reason: trimmed, emergency, deploymentConfirmed: action.deployment !== null },
        });
        return updated;
      });
      await syncTarget(ctx.orgId, lifted.targetId);
      await incidents.emitEvent(ctx, lifted.incidentId, 'CONTAINMENT_LIFTED', { actionId: lifted.id, ruleId: lifted.rule.id, reason: lifted.liftReason });
      await refreshIncidentMode(ctx, lifted.incidentId, `Containment lifted: ${lifted.liftReason ?? ''}`);
      return lifted;
    },

    async expireDue(nowIso: string): Promise<number> {
      let expired = 0;
      // Durable outbox deduplication is scoped to this rule's current expiry, including renewals.
      for (const action of await repo.listAllActive()) {
        const remaining = Date.parse(action.expiresAt) - Date.parse(nowIso);
        if (remaining <= 0 || remaining > 2 * 60 * 60_000) continue;
        const ctx: RequestContext = { orgId: action.orgId, actorId: 'system:containment-expiry', correlationId: `containment_reminder_${action.id}` };
        await notify(ctx, action.incidentId, 'containment_expiring',
          `Shield for ${action.rule.path} expires at ${action.expiresAt}. Protection will stop; renew or confirm deployment and remove it.`,
          `${action.id}:${action.expiresAt}`);
      }
      for (const action of await repo.listDue(nowIso)) {
        const ctx: RequestContext = { orgId: action.orgId, actorId: 'system:containment-expiry', correlationId: `containment_expiry_${action.id}` };
        const updated = await dbClient.withTransaction(async () => {
          const current = await repo.findById(action.orgId, action.id);
          if (!current || current.expiresAt !== action.expiresAt) return null;
          return repo.updateStatus(action.orgId, action.id, ['active', 'pending_approval'], {
            status: 'expired', expectedExpiresAt: action.expiresAt, nowIso,
            lifecycle: { deployment: current.deployment, history: [...current.history, {
              kind: 'expired', at: nowIso, actorId: ctx.actorId, note: 'Expired; this rule no longer protects traffic',
            }] },
          });
        });
        if (!updated) continue;
        expired += 1;
        if (action.approvalRequestId && action.status === 'pending_approval') {
          await dbClient.db.update(approvalRequests).set({ status: 'expired', decidedAt: nowIso, decisionReason: 'Containment approval expired' })
            .where(and(eq(approvalRequests.orgId, action.orgId), eq(approvalRequests.id, action.approvalRequestId), eq(approvalRequests.status, 'pending')));
        }
        await audits.append(ctx, { action: 'containment.expired', targetType: 'containment_action', targetId: action.id, outcome: 'success', evidence: { incidentId: action.incidentId, ruleId: action.rule.id } });
        await syncTarget(action.orgId, action.targetId);
        await incidents.emitEvent(ctx, action.incidentId, 'CONTAINMENT_EXPIRED', { actionId: action.id, ruleId: action.rule.id });
        await refreshIncidentMode(ctx, action.incidentId, 'Containment expired; this rule no longer protects traffic');
        await notify(ctx, action.incidentId, 'containment_expired',
          `Shield for ${action.rule.path} has expired. This rule no longer protects traffic. Expiry does not resolve the incident.`,
          `${action.id}:${action.expiresAt}`);
      }
      return expired;
    },

    async listPending(ctx: RequestContext) {
      return repo.listPendingByOrg(ctx.orgId);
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
