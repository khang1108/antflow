import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { NotFoundError } from '../../core/errors';
import type { RequestContext } from '../../core/context';
import type { Clock } from '../../core/security/ports';
import type { DatabaseClient } from '../../db/client';
import { missedBugReports } from '../../db/schema';
import { createSecretRedactor } from '../../engine/guardrails/secretRedactor';
import type { SecurityTargetsRepository } from '../../platform/targets/targets.repository';
import type { SkillImprovementService } from './skillImprovement.service';

export const reportMissedBugBodySchema = z
  .object({
    title: z.string().trim().min(3).max(200),
    vulnClass: z.string().trim().min(2).max(80),
    route: z.string().trim().min(1).max(300).optional(),
    description: z.string().trim().min(20).max(4000),
  })
  .strict();
export type ReportMissedBugInput = z.infer<typeof reportMissedBugBodySchema>;

export interface MissedBugReport {
  id: string;
  targetId: string;
  reportedBy: string;
  title: string;
  vulnClass: string;
  route: string | null;
  description: string;
  createdAt: string;
}

export interface MissedBugsService {
  report(ctx: RequestContext, targetId: string, input: ReportMissedBugInput): Promise<MissedBugReport>;
  list(ctx: RequestContext, targetId: string): Promise<MissedBugReport[]>;
}

/**
 * Design §10 row 1 / §10.2 trigger 2: an engineer reports a bug the campaigns missed. Stored per
 * target (no incident exists for it) as eval data, and handed to `skill-improver`, which may only
 * *propose* a skill version. The text is redacted before it is stored or reaches any prompt.
 */
export function createMissedBugsService(deps: {
  dbClient: DatabaseClient;
  targets: Pick<SecurityTargetsRepository, 'getByTargetId'>;
  clock: Clock;
  skillImprovement?: Pick<SkillImprovementService, 'trigger'>;
  collectOrgSecrets?: (orgId: string) => Promise<string[]>;
}): MissedBugsService {
  const { db } = deps.dbClient;
  return {
    async report(ctx, targetId, rawInput) {
      const input = reportMissedBugBodySchema.parse(rawInput);
      const target = await deps.targets.getByTargetId(ctx.orgId, targetId);
      if (!target) throw new NotFoundError(`Target '${targetId}' not found`);
      const redactor = createSecretRedactor(deps.collectOrgSecrets ? await deps.collectOrgSecrets(ctx.orgId) : []);
      const record: MissedBugReport = {
        id: `mbr_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
        targetId,
        reportedBy: ctx.actorId,
        title: redactor.redact(input.title),
        vulnClass: redactor.redact(input.vulnClass),
        route: input.route ? redactor.redact(input.route) : null,
        description: redactor.redact(input.description),
        createdAt: deps.clock.now().toISOString(),
      };
      await db.insert(missedBugReports).values({ ...record, orgId: ctx.orgId }).run();
      deps.skillImprovement?.trigger(ctx, {
        targetId,
        accountableHumanId: target.ownerPrincipalId,
        trigger: {
          kind: 'missed_bug',
          ref: record.id,
          report: { title: record.title, vulnClass: record.vulnClass, route: record.route, description: record.description },
        },
      });
      return record;
    },

    async list(ctx, targetId) {
      const rows = await db
        .select()
        .from(missedBugReports)
        .where(and(eq(missedBugReports.orgId, ctx.orgId), eq(missedBugReports.targetId, targetId)))
        .orderBy(desc(missedBugReports.createdAt))
        .limit(100)
        .all();
      return rows.map(({ orgId: _orgId, ...row }) => row);
    },
  };
}
