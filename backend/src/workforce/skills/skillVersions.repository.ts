import { randomUUID } from 'node:crypto';
import { and, desc, eq, max } from 'drizzle-orm';
import { z } from 'zod';
import { ConflictError, NotFoundError } from '../../core/errors';
import type { DatabaseClient } from '../../db/client';
import { skillVersions } from '../../db/schema';
import { agentTeamSchema, type AgentTeam } from '../../contracts/playbook';

export const skillVersionStatusSchema = z.enum(['proposed', 'approved', 'rejected', 'superseded']);
export type SkillVersionStatus = z.infer<typeof skillVersionStatusSchema>;
/** `held_out_bypass` is the pre-§9 name of `judge_bypass`, kept so older proposals still read. */
export const skillTriggerKindSchema = z.enum(['finding_confirmed', 'judge_bypass', 'missed_bug', 'held_out_bypass']);
export type SkillTriggerKind = z.infer<typeof skillTriggerKindSchema>;

export const skillRegressionStatusSchema = z.enum(['running', 'passed', 'failed', 'error']);
export type SkillRegressionStatus = z.infer<typeof skillRegressionStatusSchema>;

const regressionMetricsSchema = z.object({
  recall: z.number().min(0).max(1).nullable(),
  precision: z.number().min(0).max(1).nullable(),
  /** Answer-key ids found/fixed (red: confirmed true positives; blue: PoCs closed with the suite green). */
  hits: z.array(z.string()),
  notes: z.array(z.string()),
});
export type SkillRegressionMetrics = z.infer<typeof regressionMetricsSchema>;

/** Design §10.2: currently-served version vs. the proposal, per answer-key target. */
export const skillRegressionReportSchema = z.object({
  team: agentTeamSchema,
  passed: z.boolean(),
  reason: z.string(),
  targets: z.array(
    z.object({
      targetId: z.string(),
      baseline: regressionMetricsSchema,
      candidate: regressionMetricsSchema,
      passed: z.boolean(),
    }),
  ),
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  estimatedUsd: z.number().nonnegative().nullable(),
});
export type SkillRegressionReport = z.infer<typeof skillRegressionReportSchema>;

export interface SkillRegressionState {
  status: SkillRegressionStatus;
  report: SkillRegressionReport | null;
  /** Set when the run itself broke (status `error`). */
  error: string | null;
  completedAt: string | null;
}

export interface SkillVersionRecord {
  id: string;
  skillId: string;
  version: number;
  team: AgentTeam;
  body: string;
  rationale: string;
  proposedByAgent: string;
  triggerKind: SkillTriggerKind;
  triggerRef: string;
  targetId: string;
  status: SkillVersionStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  regression: SkillRegressionState | null;
}

export interface SkillVersionsRepository {
  propose(input: Omit<SkillVersionRecord, 'id' | 'version' | 'status' | 'reviewedBy' | 'reviewedAt' | 'createdAt' | 'regression'> & {
    orgId: string;
    nowIso: string;
  }): Promise<SkillVersionRecord>;
  get(orgId: string, id: string): Promise<SkillVersionRecord>;
  list(orgId: string, status?: SkillVersionStatus): Promise<SkillVersionRecord[]>;
  /** Approves one proposal and supersedes the skill's previously approved version. */
  approve(orgId: string, id: string, reviewerId: string, nowIso: string): Promise<SkillVersionRecord>;
  reject(orgId: string, id: string, reviewerId: string, nowIso: string): Promise<SkillVersionRecord>;
  latestApproved(orgId: string, skillId: string): Promise<SkillVersionRecord | null>;
  /** Marks the regression `running`; only a proposal with no run in flight can start one. */
  startRegression(orgId: string, id: string): Promise<SkillVersionRecord>;
  finishRegression(
    orgId: string,
    id: string,
    outcome: { status: Exclude<SkillRegressionStatus, 'running'>; report: SkillRegressionReport | null; error: string | null },
    nowIso: string,
  ): Promise<SkillVersionRecord>;
  /** Startup recovery: a run the process died in the middle of is an error, never a pass. */
  failInterruptedRegressions(nowIso: string): Promise<void>;
}

const storedRegressionSchema = z.object({ report: skillRegressionReportSchema.nullable(), error: z.string().nullable() });

function parseRegression(row: Row): SkillRegressionState | null {
  if (!row.regressionStatus) return null;
  const status = skillRegressionStatusSchema.parse(row.regressionStatus);
  const stored = row.regressionJson ? storedRegressionSchema.safeParse(JSON.parse(row.regressionJson)) : null;
  return {
    status,
    report: stored?.success ? stored.data.report : null,
    error: stored?.success ? stored.data.error : null,
    completedAt: row.regressionCompletedAt,
  };
}

type Row = typeof skillVersions.$inferSelect;

function toRecord(row: Row): SkillVersionRecord {
  return {
    id: row.id,
    skillId: row.skillId,
    version: row.version,
    team: agentTeamSchema.parse(row.team),
    body: row.body,
    rationale: row.rationale,
    proposedByAgent: row.proposedByAgent,
    triggerKind: skillTriggerKindSchema.parse(row.triggerKind),
    triggerRef: row.triggerRef,
    targetId: row.targetId,
    status: skillVersionStatusSchema.parse(row.status),
    reviewedBy: row.reviewedBy,
    reviewedAt: row.reviewedAt,
    createdAt: row.createdAt,
    regression: parseRegression(row),
  };
}

export function createSkillVersionsRepository(client: DatabaseClient): SkillVersionsRepository {
  const { db } = client;

  async function load(orgId: string, id: string): Promise<SkillVersionRecord> {
    const row = await db
      .select()
      .from(skillVersions)
      .where(and(eq(skillVersions.orgId, orgId), eq(skillVersions.id, id)))
      .get();
    if (!row) throw new NotFoundError(`Skill version '${id}' not found`);
    return toRecord(row);
  }

  async function review(orgId: string, id: string, status: 'approved' | 'rejected', reviewerId: string, nowIso: string) {
    const current = await load(orgId, id);
    if (current.status !== 'proposed') throw new ConflictError(`Skill version '${id}' is already ${current.status}`);
    if (status === 'approved' && current.regression?.status !== 'passed') {
      throw new ConflictError(
        `Skill version '${id}' cannot be approved: its answer-key regression has ${current.regression ? current.regression.status : 'not been run'}`,
      );
    }
    if (status === 'approved') {
      await db
        .update(skillVersions)
        .set({ status: 'superseded' })
        .where(and(eq(skillVersions.orgId, orgId), eq(skillVersions.skillId, current.skillId), eq(skillVersions.status, 'approved')))
        .run();
    }
    await db
      .update(skillVersions)
      .set({ status, reviewedBy: reviewerId, reviewedAt: nowIso })
      .where(and(eq(skillVersions.orgId, orgId), eq(skillVersions.id, id)))
      .run();
    return load(orgId, id);
  }

  return {
    async propose(input) {
      const top = await db
        .select({ v: max(skillVersions.version) })
        .from(skillVersions)
        .where(and(eq(skillVersions.orgId, input.orgId), eq(skillVersions.skillId, input.skillId)))
        .get();
      const id = `skv_${randomUUID().replace(/-/g, '').slice(0, 16)}`;
      await db
        .insert(skillVersions)
        .values({
          id,
          orgId: input.orgId,
          skillId: input.skillId,
          // v1 is the shipped SKILL.md; the first proposal is v2.
          version: (top?.v ?? 1) + 1,
          team: input.team,
          body: input.body,
          rationale: input.rationale,
          proposedByAgent: input.proposedByAgent,
          triggerKind: input.triggerKind,
          triggerRef: input.triggerRef,
          targetId: input.targetId,
          status: 'proposed',
          createdAt: input.nowIso,
        })
        .run();
      return load(input.orgId, id);
    },

    get: load,

    async list(orgId, status) {
      const rows = await db
        .select()
        .from(skillVersions)
        .where(status ? and(eq(skillVersions.orgId, orgId), eq(skillVersions.status, status)) : eq(skillVersions.orgId, orgId))
        .orderBy(desc(skillVersions.createdAt))
        .limit(100)
        .all();
      return rows.map(toRecord);
    },

    approve: (orgId, id, reviewerId, nowIso) => review(orgId, id, 'approved', reviewerId, nowIso),
    reject: (orgId, id, reviewerId, nowIso) => review(orgId, id, 'rejected', reviewerId, nowIso),

    async latestApproved(orgId, skillId) {
      const row = await db
        .select()
        .from(skillVersions)
        .where(and(eq(skillVersions.orgId, orgId), eq(skillVersions.skillId, skillId), eq(skillVersions.status, 'approved')))
        .orderBy(desc(skillVersions.version))
        .get();
      return row ? toRecord(row) : null;
    },

    async startRegression(orgId, id) {
      const current = await load(orgId, id);
      if (current.status !== 'proposed') throw new ConflictError(`Skill version '${id}' is already ${current.status}`);
      if (current.regression?.status === 'running') throw new ConflictError(`A regression of '${id}' is already running`);
      await db
        .update(skillVersions)
        .set({ regressionStatus: 'running', regressionJson: null, regressionCompletedAt: null })
        .where(and(eq(skillVersions.orgId, orgId), eq(skillVersions.id, id)))
        .run();
      return load(orgId, id);
    },

    async finishRegression(orgId, id, outcome, nowIso) {
      await db
        .update(skillVersions)
        .set({
          regressionStatus: outcome.status,
          regressionJson: JSON.stringify(storedRegressionSchema.parse({ report: outcome.report, error: outcome.error })),
          regressionCompletedAt: nowIso,
        })
        .where(and(eq(skillVersions.orgId, orgId), eq(skillVersions.id, id)))
        .run();
      return load(orgId, id);
    },

    async failInterruptedRegressions(nowIso) {
      await db
        .update(skillVersions)
        .set({
          regressionStatus: 'error',
          regressionJson: JSON.stringify({ report: null, error: 'Interrupted by a backend restart' }),
          regressionCompletedAt: nowIso,
        })
        .where(eq(skillVersions.regressionStatus, 'running'))
        .run();
    },
  };
}

/** What `load_skill` calls: the org's approved body for a skill, or null for the shipped SKILL.md. */
export function skillOverrideResolver(
  repo: Pick<SkillVersionsRepository, 'latestApproved'>,
  orgId: string,
): (skillId: string) => Promise<string | null> {
  return async (skillId) => (await repo.latestApproved(orgId, skillId))?.body ?? null;
}
