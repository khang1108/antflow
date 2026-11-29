import { z } from 'zod';
import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { containmentActions, detectionRules } from '../../db/schema';
import {
  containmentActionSchema,
  containmentDeploymentSchema,
  containmentHistoryEntrySchema,
  containmentReviewSchema,
  detectionRuleSchema,
  gatewayRuleSchema,
  type ContainmentAction,
  type ContainmentActionStatus,
  type ContainmentReview,
  type DetectionRule,
  type GatewayRule,
} from '../../contracts/incident';

function mapAction(row: typeof containmentActions.$inferSelect): ContainmentAction {
  const lifecycle = z.object({ deployment: containmentDeploymentSchema.nullable().default(null), history: z.array(containmentHistoryEntrySchema).default([]), review: containmentReviewSchema.nullable().default(null) }).parse(JSON.parse(row.lifecycleJson) as unknown);
  return containmentActionSchema.parse({ ...row, ...lifecycle, rule: gatewayRuleSchema.parse(JSON.parse(row.ruleJson) as unknown) });
}

function mapDetection(row: typeof detectionRules.$inferSelect): DetectionRule {
  return detectionRuleSchema.parse({ ...row, rule: gatewayRuleSchema.parse(JSON.parse(row.ruleJson) as unknown) });
}

export interface CreateContainmentInput {
  incidentId: string;
  targetId: string;
  status: Extract<ContainmentActionStatus, 'active' | 'pending_approval'>;
  rule: GatewayRule;
  policyId: string | null;
  approvalRequestId: string | null;
  expiresAt: string;
  nowIso: string;
}

/** Every query is scoped by orgId. */
export function createContainmentRepository(client: DatabaseClient) {
  return {
    async create(orgId: string, input: CreateContainmentInput): Promise<ContainmentAction> {
      const row = {
        id: `cta_${randomUUID()}`,
        orgId,
        incidentId: input.incidentId,
        targetId: input.targetId,
        kind: input.rule.kind,
        status: input.status,
        ruleJson: JSON.stringify(input.rule),
        policyId: input.policyId,
        approvalRequestId: input.approvalRequestId,
        activatedAt: input.status === 'active' ? input.nowIso : null,
        expiresAt: input.expiresAt,
        liftedAt: null,
        liftedBy: null,
        liftReason: null,
        lifecycleJson: '{}',
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      };
      await client.db.insert(containmentActions).values(row);
      return mapAction(row);
    },
    async findById(orgId: string, id: string) {
      const row = await client.db.select().from(containmentActions)
        .where(and(eq(containmentActions.orgId, orgId), eq(containmentActions.id, id))).get();
      return row ? mapAction(row) : null;
    },
    async listByIncident(orgId: string, incidentId: string) {
      const rows = await client.db.select().from(containmentActions)
        .where(and(eq(containmentActions.orgId, orgId), eq(containmentActions.incidentId, incidentId)))
        .orderBy(desc(containmentActions.createdAt));
      return rows.map(mapAction);
    },
    /** Org-wide containment proposals still waiting for a human (Approvals page). */
    async listPendingByOrg(orgId: string) {
      const rows = await client.db.select().from(containmentActions)
        .where(and(eq(containmentActions.orgId, orgId), eq(containmentActions.status, 'pending_approval')))
        .orderBy(desc(containmentActions.createdAt));
      return rows.map(mapAction);
    },
    async listActiveByTarget(orgId: string, targetId: string) {
      const rows = await client.db.select().from(containmentActions)
        .where(and(eq(containmentActions.orgId, orgId), eq(containmentActions.targetId, targetId), eq(containmentActions.status, 'active')))
        .orderBy(asc(containmentActions.createdAt));
      return rows.map(mapAction);
    },
    /** All orgs: used once at boot to re-arm the in-memory gateway. */
    async listAllActive() {
      const rows = await client.db.select().from(containmentActions).where(eq(containmentActions.status, 'active'));
      return rows.map(mapAction);
    },
    /** All orgs: active or pending actions past expiry. */
    async listDue(nowIso: string) {
      const rows = await client.db.select().from(containmentActions)
        .where(and(inArray(containmentActions.status, ['active', 'pending_approval']), lte(containmentActions.expiresAt, nowIso)));
      return rows.map(mapAction);
    },
    /** Compare-and-set on status; returns null when the row was not in `from`. */
    async updateStatus(
      orgId: string,
      id: string,
      from: readonly ContainmentActionStatus[],
      patch: { status: ContainmentActionStatus; activatedAt?: string; expiresAt?: string; liftedAt?: string; liftedBy?: string; liftReason?: string; lifecycle?: Pick<ContainmentAction, 'deployment' | 'history'>; expectedExpiresAt?: string; nowIso: string },
    ): Promise<ContainmentAction | null> {
      const result = await client.db.update(containmentActions)
        .set({
          status: patch.status,
          activatedAt: patch.activatedAt,
          expiresAt: patch.expiresAt,
          liftedAt: patch.liftedAt,
          liftedBy: patch.liftedBy,
          liftReason: patch.liftReason,
          // Merge, so lifecycle keys this patch does not own (the Officer's review) survive.
          lifecycleJson: patch.lifecycle ? sql`json_patch(${containmentActions.lifecycleJson}, ${JSON.stringify(patch.lifecycle)})` : undefined,
          updatedAt: patch.nowIso,
        })
        .where(and(eq(containmentActions.orgId, orgId), eq(containmentActions.id, id), inArray(containmentActions.status, [...from]), patch.expectedExpiresAt ? eq(containmentActions.expiresAt, patch.expectedExpiresAt) : undefined))
        .returning();
      const row = result[0];
      return row ? mapAction(row) : null;
    },
    /**
     * Attaches the Containment Officer's review. Writes only `lifecycle_json.review`: the rule,
     * status, expiry and approval of the action are untouched by construction (I-7).
     */
    async setReview(orgId: string, id: string, review: ContainmentReview): Promise<ContainmentAction | null> {
      const parsed = containmentReviewSchema.parse(review);
      const result = await client.db.update(containmentActions)
        .set({ lifecycleJson: sql`json_set(${containmentActions.lifecycleJson}, '$.review', json(${JSON.stringify(parsed)}))` })
        .where(and(eq(containmentActions.orgId, orgId), eq(containmentActions.id, id)))
        .returning();
      const row = result[0];
      return row ? mapAction(row) : null;
    },
    async createDetectionRule(orgId: string, input: { incidentId: string; targetId: string; rule: GatewayRule; nowIso: string }) {
      const existing = await client.db.select().from(detectionRules)
        .where(and(eq(detectionRules.orgId, orgId), eq(detectionRules.incidentId, input.incidentId))).all();
      const same = existing.map(mapDetection).find((d) => d.rule.id === input.rule.id);
      if (same) return same;
      const row = {
        id: `det_${randomUUID()}`,
        orgId,
        incidentId: input.incidentId,
        targetId: input.targetId,
        ruleJson: JSON.stringify(input.rule),
        hits: 0,
        lastHitAt: null,
        createdAt: input.nowIso,
      };
      await client.db.insert(detectionRules).values(row);
      return mapDetection(row);
    },
    async listDetectionRules(orgId: string, incidentId: string) {
      const rows = await client.db.select().from(detectionRules)
        .where(and(eq(detectionRules.orgId, orgId), eq(detectionRules.incidentId, incidentId)))
        .orderBy(desc(detectionRules.createdAt));
      return rows.map(mapDetection);
    },
    /** Adds hits to every detection rule of the target carrying this gateway rule id. */
    async addHits(orgId: string, targetId: string, ruleId: string, hits: number, lastHitAt: string) {
      const rows = await client.db.select().from(detectionRules)
        .where(and(eq(detectionRules.orgId, orgId), eq(detectionRules.targetId, targetId))).all();
      for (const row of rows) {
        if (mapDetection(row).rule.id !== ruleId) continue;
        await client.db.update(detectionRules)
          .set({ hits: sql`${detectionRules.hits} + ${hits}`, lastHitAt })
          .where(and(eq(detectionRules.orgId, orgId), eq(detectionRules.id, row.id)));
      }
    },
  };
}
export type ContainmentRepository = ReturnType<typeof createContainmentRepository>;
