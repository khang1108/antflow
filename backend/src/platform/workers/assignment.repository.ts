import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { assignments } from '../../db/schema';
import { ConflictError, NotFoundError, type RequestContext } from '../../core/context';

export interface AssignmentRecord {
  id: string;
  orgId: string;
  workerId: string;
  requesterPrincipalId: string;
  title: string;
  goal: string;
  acceptanceCriteria: string[];
  priority: string;
  status: string;
  ownerPrincipalId: string;
  deadlineAt: string | null;
  version: number;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateAssignmentInput {
  id?: string;
  workerId: string;
  title: string;
  goal: string;
  acceptanceCriteria: string[];
  priority: string;
  status?: string;
  ownerPrincipalId?: string;
  deadlineAt?: string | null;
}

export interface AssignmentRepository {
  listByOrg(orgId: string): Promise<AssignmentRecord[]>;
  getById(orgId: string, assignmentId: string): Promise<AssignmentRecord | null>;
  create(ctx: RequestContext, input: CreateAssignmentInput): Promise<AssignmentRecord>;
  updateStatus(
    ctx: RequestContext,
    input: { assignmentId: string; nextStatus: string; expectedVersion: number },
  ): Promise<AssignmentRecord>;
}

function mapRow(row: typeof assignments.$inferSelect): AssignmentRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    workerId: row.workerId,
    requesterPrincipalId: row.requesterPrincipalId,
    title: row.title,
    goal: row.goal,
    acceptanceCriteria: JSON.parse(row.acceptanceCriteriaJson) as string[],
    priority: row.priority,
    status: row.status,
    ownerPrincipalId: row.ownerPrincipalId,
    deadlineAt: row.deadlineAt,
    version: row.version,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createAssignmentRepository(
  client: DatabaseClient,
): AssignmentRepository {
  return {
    async listByOrg(orgId) {
      const rows = await client.db
        .select()
        .from(assignments)
        .where(eq(assignments.orgId, orgId))
        .orderBy(desc(assignments.createdAt))
        .all();
      return rows.map(mapRow);
    },

    async getById(orgId, assignmentId) {
      const row = await client.db
        .select()
        .from(assignments)
        .where(and(eq(assignments.orgId, orgId), eq(assignments.id, assignmentId)))
        .get();
      return row ? mapRow(row) : null;
    },

    async create(ctx, input) {
      const id = input.id ?? `asg_${randomUUID()}`;
      const now = new Date().toISOString();
      const status = input.status ?? 'backlog';
      const ownerPrincipalId = input.ownerPrincipalId ?? ctx.actorId;

      await client.db.insert(assignments).values({
        id,
        orgId: ctx.orgId,
        workerId: input.workerId,
        requesterPrincipalId: ctx.actorId,
        title: input.title,
        goal: input.goal,
        acceptanceCriteriaJson: JSON.stringify(input.acceptanceCriteria),
        priority: input.priority,
        status,
        ownerPrincipalId,
        deadlineAt: input.deadlineAt ?? null,
        version: 1,
        createdBy: ctx.actorId,
        updatedBy: ctx.actorId,
        createdAt: now,
        updatedAt: now,
      });

      return {
        id,
        orgId: ctx.orgId,
        workerId: input.workerId,
        requesterPrincipalId: ctx.actorId,
        title: input.title,
        goal: input.goal,
        acceptanceCriteria: input.acceptanceCriteria,
        priority: input.priority,
        status,
        ownerPrincipalId,
        deadlineAt: input.deadlineAt ?? null,
        version: 1,
        createdBy: ctx.actorId,
        updatedBy: ctx.actorId,
        createdAt: now,
        updatedAt: now,
      };
    },

    async updateStatus(ctx, input) {
      const existing = await this.getById(ctx.orgId, input.assignmentId);
      if (!existing) {
        throw new NotFoundError(
          `Assignment ${input.assignmentId} not found in org ${ctx.orgId}`,
        );
      }
      if (existing.version !== input.expectedVersion) {
        throw new ConflictError(
          `Assignment ${input.assignmentId} version mismatch (expected ${input.expectedVersion}, actual ${existing.version})`,
        );
      }

      const now = new Date().toISOString();
      const nextVersion = existing.version + 1;
      await client.db
        .update(assignments)
        .set({
          status: input.nextStatus,
          version: nextVersion,
          updatedBy: ctx.actorId,
          updatedAt: now,
        })
        .where(
          and(
            eq(assignments.id, input.assignmentId),
            eq(assignments.orgId, ctx.orgId),
            eq(assignments.version, input.expectedVersion),
          ),
        );

      return {
        ...existing,
        status: input.nextStatus,
        version: nextVersion,
        updatedBy: ctx.actorId,
        updatedAt: now,
      };
    },
  };
}
