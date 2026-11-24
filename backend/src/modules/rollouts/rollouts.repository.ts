import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { rolloutSteps, rollouts } from '../../db/schema';
import { ConflictError } from '../../core/errors';
import {
  canaryConfigSchema,
  rolloutSchema,
  variantMetricsSchema,
  type CanaryConfig,
  type Rollout,
  type RolloutStatus,
  type RolloutStep,
  type RolloutStepVerdict,
  type VariantMetrics,
} from '../security-engine/contracts/incident';
import { ACTIVE_ROLLOUT_STATUSES } from './rollouts.stateMachine';

function parseMetrics(json: string | null): VariantMetrics | null {
  return json ? variantMetricsSchema.parse(JSON.parse(json) as unknown) : null;
}

function mapStep(row: typeof rolloutSteps.$inferSelect): RolloutStep {
  return {
    index: row.stepIndex,
    weightPct: row.weightPct,
    startedAt: row.startedAt,
    endedAt: row.endedAt,
    stable: parseMetrics(row.stableMetricsJson),
    candidate: parseMetrics(row.candidateMetricsJson),
    invariantsPassed: row.invariantsPassed,
    exploitReplayBlocked: row.exploitReplayBlocked,
    verdict: row.verdict as RolloutStepVerdict,
    violation: row.violation,
  };
}

export interface CreateRolloutInput {
  incidentId: string;
  findingId: string;
  targetId: string;
  policyId: string;
  commitSha: string;
  diffSha256: string;
  canary: CanaryConfig;
  startedBy: string;
  nowIso: string;
}

export interface RolloutPatch {
  status?: RolloutStatus;
  currentStep?: number;
  rollbackReason?: string;
  rollbackLatencyMs?: number;
  candidateRequestsBeforeRollback?: number;
  promotedAt?: string;
  confirmDeadline?: string;
  endedAt?: string;
}

export interface StepResultPatch {
  stable: VariantMetrics | null;
  candidate: VariantMetrics | null;
  invariantsPassed: boolean | null;
  exploitReplayBlocked: boolean | null;
  verdict: RolloutStepVerdict;
  violation: string | null;
  endedAt: string | null;
}

/** Every query is scoped by orgId, except the boot/ticker scans that span all orgs. */
export function createRolloutsRepository(client: DatabaseClient) {
  async function load(row: typeof rollouts.$inferSelect): Promise<Rollout> {
    const steps = await client.db.select().from(rolloutSteps)
      .where(and(eq(rolloutSteps.orgId, row.orgId), eq(rolloutSteps.rolloutId, row.id)))
      .orderBy(asc(rolloutSteps.stepIndex));
    return rolloutSchema.parse({
      ...row,
      canary: canaryConfigSchema.parse(JSON.parse(row.canaryJson) as unknown),
      steps: steps.map(mapStep),
    });
  }

  return {
    /** The partial unique index turns a second active rollout on the target into a ConflictError. */
    async create(orgId: string, input: CreateRolloutInput): Promise<Rollout> {
      const row = {
        id: `ro_${randomUUID()}`,
        orgId,
        incidentId: input.incidentId,
        findingId: input.findingId,
        targetId: input.targetId,
        policyId: input.policyId,
        commitSha: input.commitSha,
        diffSha256: input.diffSha256,
        status: 'pending',
        currentStep: null,
        canaryJson: JSON.stringify(input.canary),
        rollbackReason: null,
        rollbackLatencyMs: null,
        candidateRequestsBeforeRollback: null,
        promotedAt: null,
        confirmDeadline: null,
        startedAt: input.nowIso,
        endedAt: null,
        startedBy: input.startedBy,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      };
      try {
        await client.db.insert(rollouts).values(row);
      } catch (error) {
        if (error instanceof Error && /UNIQUE/i.test(error.message)) {
          throw new ConflictError(`Another rollout is already active on target ${input.targetId}`);
        }
        throw error;
      }
      return load(row);
    },
    async findById(orgId: string, id: string) {
      const row = await client.db.select().from(rollouts).where(and(eq(rollouts.orgId, orgId), eq(rollouts.id, id))).get();
      return row ? load(row) : null;
    },
    async listByIncident(orgId: string, incidentId: string) {
      const rows = await client.db.select().from(rollouts)
        .where(and(eq(rollouts.orgId, orgId), eq(rollouts.incidentId, incidentId)))
        .orderBy(desc(rollouts.startedAt));
      return Promise.all(rows.map(load));
    },
    async findActiveByTarget(orgId: string, targetId: string) {
      const row = await client.db.select().from(rollouts)
        .where(and(eq(rollouts.orgId, orgId), eq(rollouts.targetId, targetId), inArray(rollouts.status, [...ACTIVE_ROLLOUT_STATUSES])))
        .get();
      return row ? load(row) : null;
    },
    /** All orgs: drives the ticker and boot recovery. */
    async listAllActive() {
      const rows = await client.db.select().from(rollouts).where(inArray(rollouts.status, [...ACTIVE_ROLLOUT_STATUSES]));
      return Promise.all(rows.map(load));
    },
    /** Compare-and-set on status; null when the rollout is no longer in one of `from`. */
    async update(orgId: string, id: string, from: readonly RolloutStatus[], patch: RolloutPatch & { nowIso: string }) {
      const { nowIso, ...rest } = patch;
      const result = await client.db.update(rollouts)
        .set({ ...rest, updatedAt: nowIso })
        .where(and(eq(rollouts.orgId, orgId), eq(rollouts.id, id), inArray(rollouts.status, [...from])))
        .returning();
      const row = result[0];
      return row ? load(row) : null;
    },
    async startStep(orgId: string, rolloutId: string, stepIndex: number, weightPct: number, nowIso: string) {
      await client.db.insert(rolloutSteps).values({
        id: `rs_${randomUUID()}`, orgId, rolloutId, stepIndex, weightPct, startedAt: nowIso,
        endedAt: null, stableMetricsJson: null, candidateMetricsJson: null, invariantsPassed: null,
        exploitReplayBlocked: null, verdict: 'pending', violation: null,
      });
    },
    /** Records the latest measurements (and verdict once decided) on the step row. */
    async updateStep(orgId: string, rolloutId: string, stepIndex: number, patch: StepResultPatch) {
      await client.db.update(rolloutSteps)
        .set({
          stableMetricsJson: patch.stable ? JSON.stringify(patch.stable) : null,
          candidateMetricsJson: patch.candidate ? JSON.stringify(patch.candidate) : null,
          invariantsPassed: patch.invariantsPassed,
          exploitReplayBlocked: patch.exploitReplayBlocked,
          verdict: patch.verdict,
          violation: patch.violation,
          endedAt: patch.endedAt,
        })
        .where(and(eq(rolloutSteps.orgId, orgId), eq(rolloutSteps.rolloutId, rolloutId), eq(rolloutSteps.stepIndex, stepIndex)));
    },
  };
}
export type RolloutsRepository = ReturnType<typeof createRolloutsRepository>;
