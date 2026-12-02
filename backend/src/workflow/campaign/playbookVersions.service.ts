import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import type { RequestContext } from '../../core/context';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import type { AuditRepository } from '../../core/auditRepository';
import type { Clock } from '../../core/security';
import type { PlaybookDefinition } from '../../contracts/playbook';
import type { DatabaseClient } from '../../db/client';
import { playbookVersions } from '../../db/schema';
import { parsePlaybookMarkdown } from '../../workforce/harness/definitions/playbooks';

/**
 * Design §10 row 5 / plan 6.9: org-edited playbook versions. The shipped file is the baseline
 * version; an engineer proposes a full new markdown body, validated exactly like a shipped file
 * (frontmatter schema, same id, non-empty body). It is served to campaigns only after a SECOND
 * person activates it through an activation request (§10.1). Regression before activation has no
 * runner (the in-repo benchmark was removed, design §11 status note): the version records
 * `regression: not_available` and activation still needs the second approver.
 */

export const playbookVersionStatusSchema = z.enum(['proposed', 'active', 'superseded', 'rejected']);
export type PlaybookVersionStatus = z.infer<typeof playbookVersionStatusSchema>;

export const proposePlaybookVersionBodySchema = z
  .object({
    markdown: z.string().min(1).max(40_000),
    rationale: z.string().trim().min(1).max(2000),
  })
  .strict();

export interface PlaybookVersionRecord {
  id: string;
  playbookId: string;
  version: number;
  markdown: string;
  rationale: string;
  proposedBy: string;
  status: PlaybookVersionStatus;
  regression: 'not_available';
  createdAt: string;
  activatedAt: string | null;
}

export interface PlaybookVersionService {
  propose(ctx: RequestContext, playbookId: string, input: unknown): Promise<PlaybookVersionRecord>;
  list(ctx: RequestContext, playbookId?: string): Promise<PlaybookVersionRecord[]>;
  activate(ctx: RequestContext, id: string): Promise<PlaybookVersionRecord>;
  reject(ctx: RequestContext, id: string): Promise<PlaybookVersionRecord>;
  /** Shipped playbooks with each org-activated version laid over its shipped file. */
  effectivePlaybooks(orgId: string): Promise<ReadonlyMap<string, PlaybookDefinition>>;
}

type Row = typeof playbookVersions.$inferSelect;
const toRecord = (row: Row): PlaybookVersionRecord => ({
  id: row.id,
  playbookId: row.playbookId,
  version: row.version,
  markdown: row.markdown,
  rationale: row.rationale,
  proposedBy: row.proposedBy,
  status: playbookVersionStatusSchema.catch('rejected').parse(row.status),
  regression: 'not_available',
  createdAt: row.createdAt,
  activatedAt: row.activatedAt,
});

function definitionFrom(record: Pick<PlaybookVersionRecord, 'playbookId' | 'version' | 'markdown'>): PlaybookDefinition {
  const def = parsePlaybookMarkdown(record.markdown, `org playbook ${record.playbookId} v${record.version}`);
  if (def.frontmatter.id !== record.playbookId) throw new ValidationError(`The markdown's id '${def.frontmatter.id}' must stay '${record.playbookId}'`);
  return { ...def, frontmatter: { ...def.frontmatter, version: record.version } };
}

export function createPlaybookVersionService(deps: {
  dbClient: DatabaseClient;
  audits: Pick<AuditRepository, 'append'>;
  clock: Clock;
  shipped: () => ReadonlyMap<string, PlaybookDefinition>;
}): PlaybookVersionService {
  const db = deps.dbClient.db;
  async function load(orgId: string, id: string): Promise<PlaybookVersionRecord> {
    const row = await db.select().from(playbookVersions).where(and(eq(playbookVersions.orgId, orgId), eq(playbookVersions.id, id))).get();
    if (!row) throw new NotFoundError(`Playbook version '${id}' not found`);
    return toRecord(row);
  }
  const audit = (ctx: RequestContext, action: string, record: PlaybookVersionRecord) =>
    deps.audits.append(ctx, {
      action,
      targetType: 'playbook',
      targetId: record.playbookId,
      outcome: 'success',
      evidence: { playbookVersionId: record.id, version: record.version },
    });

  return {
    async propose(ctx, playbookId, rawInput) {
      const shipped = deps.shipped().get(playbookId);
      if (!shipped) throw new NotFoundError(`Unknown playbook '${playbookId}'`);
      const input = proposePlaybookVersionBodySchema.parse(rawInput);
      const latest = await db
        .select()
        .from(playbookVersions)
        .where(and(eq(playbookVersions.orgId, ctx.orgId), eq(playbookVersions.playbookId, playbookId)))
        .orderBy(desc(playbookVersions.version))
        .get();
      const version = Math.max(shipped.frontmatter.version, latest?.version ?? 0) + 1;
      definitionFrom({ playbookId, version, markdown: input.markdown }); // validate before storing
      const record: PlaybookVersionRecord = {
        id: `pbv_${randomUUID().replace(/-/g, '').slice(0, 16)}`,
        playbookId,
        version,
        markdown: input.markdown,
        rationale: input.rationale,
        proposedBy: ctx.actorId,
        status: 'proposed',
        regression: 'not_available',
        createdAt: deps.clock.now().toISOString(),
        activatedAt: null,
      };
      try {
        await db.insert(playbookVersions).values({
          id: record.id, orgId: ctx.orgId, playbookId, version, markdown: record.markdown, rationale: record.rationale,
          proposedBy: record.proposedBy, status: record.status, createdAt: record.createdAt, activatedAt: null,
        });
      } catch {
        throw new ConflictError(`Playbook ${playbookId} v${version} was proposed concurrently; retry`);
      }
      await audit(ctx, 'playbook.version_proposed', record);
      return record;
    },

    async list(ctx, playbookId) {
      const where = [eq(playbookVersions.orgId, ctx.orgId)];
      if (playbookId) where.push(eq(playbookVersions.playbookId, playbookId));
      return (await db.select().from(playbookVersions).where(and(...where)).orderBy(desc(playbookVersions.createdAt)).limit(200).all()).map(toRecord);
    },

    async activate(ctx, id) {
      const record = await load(ctx.orgId, id);
      if (record.status !== 'proposed') throw new ValidationError(`Playbook version ${id} is ${record.status}; only a proposed version can be activated`);
      definitionFrom(record); // a version that no longer validates is never served
      const nowIso = deps.clock.now().toISOString();
      // Activate, then supersede the previous active one. Between the two writes the highest
      // active version wins (effectivePlaybooks), so a crash never serves an older version.
      await db.update(playbookVersions).set({ status: 'active', activatedAt: nowIso }).where(and(eq(playbookVersions.orgId, ctx.orgId), eq(playbookVersions.id, id)));
      await db
        .update(playbookVersions)
        .set({ status: 'superseded' })
        .where(
          and(
            eq(playbookVersions.orgId, ctx.orgId),
            eq(playbookVersions.playbookId, record.playbookId),
            eq(playbookVersions.status, 'active'),
            ne(playbookVersions.id, id),
          ),
        );
      const active = await load(ctx.orgId, id);
      await audit(ctx, 'playbook.version_activated', active);
      return active;
    },

    async reject(ctx, id) {
      const record = await load(ctx.orgId, id);
      if (record.status !== 'proposed') throw new ValidationError(`Playbook version ${id} is ${record.status}; only a proposed version can be rejected`);
      await db.update(playbookVersions).set({ status: 'rejected' }).where(and(eq(playbookVersions.orgId, ctx.orgId), eq(playbookVersions.id, id)));
      const rejected = await load(ctx.orgId, id);
      await audit(ctx, 'playbook.version_rejected', rejected);
      return rejected;
    },

    async effectivePlaybooks(orgId) {
      const shipped = deps.shipped();
      const rows = await db.select().from(playbookVersions).where(and(eq(playbookVersions.orgId, orgId), eq(playbookVersions.status, 'active'))).orderBy(asc(playbookVersions.version)).all();
      if (rows.length === 0) return shipped;
      const merged = new Map(shipped);
      for (const row of rows) {
        if (!shipped.has(row.playbookId)) continue;
        try {
          merged.set(row.playbookId, definitionFrom(toRecord(row)));
        } catch {
          // Fails closed to the shipped file, never to a half-parsed version.
        }
      }
      return merged;
    },
  };
}
