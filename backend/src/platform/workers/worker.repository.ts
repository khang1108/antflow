import { randomUUID } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../../db/client';
import { digitalWorkers, jobDescriptionVersions } from '../../db/schema';
import { ConflictError, NotFoundError, type RequestContext } from '../../core/context';

export interface WorkerRecord {
  id: string;
  orgId: string;
  displayName: string;
  roleTitle: string;
  department: string;
  summary: string;
  accentColor: string;
  accountableHumanId: string;
  lifecycleState: string;
  activeJdVersionId: string | null;
  runtimeBindingRef: string | null;
  version: number;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface JobDescriptionVersionRecord {
  id: string;
  orgId: string;
  workerId: string;
  versionNumber: number;
  mission: string;
  responsibilities: string[];
  permittedOutcomes: string[];
  capabilities: string[];
  escalationPolicy: string;
  kpis: string[];
  policyRefs: string[];
  createdBy: string;
  createdAt: string;
}

export interface CreateWorkerWithJdInput {
  id?: string;
  displayName: string;
  roleTitle: string;
  department?: string;
  summary?: string;
  accentColor?: string;
  accountableHumanId: string;
  lifecycleState?: string;
  runtimeBindingRef?: string | null;
  initialJd: {
    mission: string;
    responsibilities: string[];
    permittedOutcomes: string[];
    capabilities: string[];
    escalationPolicy: string;
    kpis: string[];
    policyRefs: string[];
  };
}

export interface UpdateWorkerProfileInput {
  workerId: string;
  expectedVersion: number;
  displayName?: string;
  roleTitle?: string;
  department?: string;
  summary?: string;
  accentColor?: string;
  accountableHumanId?: string;
  runtimeBindingRef?: string | null;
}

export interface CreateJdVersionInput {
  workerId: string;
  mission: string;
  responsibilities: string[];
  permittedOutcomes: string[];
  capabilities: string[];
  escalationPolicy: string;
  kpis: string[];
  policyRefs: string[];
}

export interface WorkerRepository {
  listByOrg(orgId: string): Promise<WorkerRecord[]>;
  getById(orgId: string, workerId: string): Promise<WorkerRecord | null>;
  createWithInitialJd(
    ctx: RequestContext,
    input: CreateWorkerWithJdInput,
  ): Promise<{ worker: WorkerRecord; jdVersion: JobDescriptionVersionRecord }>;
  updateProfile(ctx: RequestContext, input: UpdateWorkerProfileInput): Promise<WorkerRecord>;
  updateLifecycleState(
    ctx: RequestContext,
    input: { workerId: string; nextState: string; expectedVersion: number },
  ): Promise<WorkerRecord>;
  listJdVersions(orgId: string, workerId: string): Promise<JobDescriptionVersionRecord[]>;
  createJdVersion(
    ctx: RequestContext,
    input: CreateJdVersionInput,
  ): Promise<JobDescriptionVersionRecord>;
  deleteById(orgId: string, workerId: string): Promise<boolean>;
}

function mapJdRow(
  row: typeof jobDescriptionVersions.$inferSelect,
): JobDescriptionVersionRecord {
  return {
    id: row.id,
    orgId: row.orgId,
    workerId: row.workerId,
    versionNumber: row.versionNumber,
    mission: row.mission,
    responsibilities: JSON.parse(row.responsibilitiesJson) as string[],
    permittedOutcomes: JSON.parse(row.permittedOutcomesJson) as string[],
    capabilities: JSON.parse(row.capabilitiesJson) as string[],
    escalationPolicy: row.escalationPolicy,
    kpis: JSON.parse(row.kpisJson) as string[],
    policyRefs: JSON.parse(row.policyRefsJson) as string[],
    createdBy: row.createdBy,
    createdAt: row.createdAt,
  };
}

export function createWorkerRepository(client: DatabaseClient): WorkerRepository {
  return {
    async listByOrg(orgId) {
      return client.db
        .select()
        .from(digitalWorkers)
        .where(eq(digitalWorkers.orgId, orgId))
        .orderBy(desc(digitalWorkers.createdAt))
        .all();
    },

    async getById(orgId, workerId) {
      const row = await client.db
        .select()
        .from(digitalWorkers)
        .where(and(eq(digitalWorkers.orgId, orgId), eq(digitalWorkers.id, workerId)))
        .get();
      return row ?? null;
    },

    async createWithInitialJd(ctx, input) {
      const workerId = input.id ?? `wrk_${randomUUID()}`;
      const jdId = `jd_${randomUUID()}`;
      const now = new Date().toISOString();
      const lifecycleState = input.lifecycleState ?? 'draft';

      return client.withTransaction(async () => {
        const worker: WorkerRecord = {
          id: workerId,
          orgId: ctx.orgId,
          displayName: input.displayName,
          roleTitle: input.roleTitle,
          department: input.department ?? '',
          summary: input.summary ?? '',
          accentColor: input.accentColor ?? 'purple',
          accountableHumanId: input.accountableHumanId,
          lifecycleState,
          activeJdVersionId: jdId,
          runtimeBindingRef: input.runtimeBindingRef ?? null,
          version: 1,
          createdBy: ctx.actorId,
          updatedBy: ctx.actorId,
          createdAt: now,
          updatedAt: now,
        };

        await client.db.insert(digitalWorkers).values(worker);

        await client.db.insert(jobDescriptionVersions).values({
          id: jdId,
          orgId: ctx.orgId,
          workerId,
          versionNumber: 1,
          mission: input.initialJd.mission,
          responsibilitiesJson: JSON.stringify(input.initialJd.responsibilities),
          permittedOutcomesJson: JSON.stringify(input.initialJd.permittedOutcomes),
          capabilitiesJson: JSON.stringify(input.initialJd.capabilities),
          escalationPolicy: input.initialJd.escalationPolicy,
          kpisJson: JSON.stringify(input.initialJd.kpis),
          policyRefsJson: JSON.stringify(input.initialJd.policyRefs),
          createdBy: ctx.actorId,
          createdAt: now,
        });

        return {
          worker,
          jdVersion: {
            id: jdId,
            orgId: ctx.orgId,
            workerId,
            versionNumber: 1,
            mission: input.initialJd.mission,
            responsibilities: input.initialJd.responsibilities,
            permittedOutcomes: input.initialJd.permittedOutcomes,
            capabilities: input.initialJd.capabilities,
            escalationPolicy: input.initialJd.escalationPolicy,
            kpis: input.initialJd.kpis,
            policyRefs: input.initialJd.policyRefs,
            createdBy: ctx.actorId,
            createdAt: now,
          },
        };
      });
    },

    async updateProfile(ctx, input) {
      const now = new Date().toISOString();
      const existing = await this.getById(ctx.orgId, input.workerId);
      if (!existing) {
        throw new NotFoundError(`Worker ${input.workerId} not found in org ${ctx.orgId}`);
      }
      if (existing.version !== input.expectedVersion) {
        throw new ConflictError(
          `Worker ${input.workerId} version mismatch (expected ${input.expectedVersion}, actual ${existing.version})`,
        );
      }

      const next: WorkerRecord = {
        ...existing,
        displayName: input.displayName ?? existing.displayName,
        roleTitle: input.roleTitle ?? existing.roleTitle,
        department: input.department ?? existing.department,
        summary: input.summary ?? existing.summary,
        accentColor: input.accentColor ?? existing.accentColor,
        accountableHumanId: input.accountableHumanId ?? existing.accountableHumanId,
        runtimeBindingRef:
          input.runtimeBindingRef !== undefined
            ? input.runtimeBindingRef
            : existing.runtimeBindingRef,
        version: existing.version + 1,
        updatedBy: ctx.actorId,
        updatedAt: now,
      };

      await client.db
        .update(digitalWorkers)
        .set({
          displayName: next.displayName,
          roleTitle: next.roleTitle,
          department: next.department,
          summary: next.summary,
          accentColor: next.accentColor,
          accountableHumanId: next.accountableHumanId,
          runtimeBindingRef: next.runtimeBindingRef,
          version: next.version,
          updatedBy: next.updatedBy,
          updatedAt: next.updatedAt,
        })
        .where(
          and(
            eq(digitalWorkers.id, input.workerId),
            eq(digitalWorkers.orgId, ctx.orgId),
            eq(digitalWorkers.version, input.expectedVersion),
          ),
        );

      return next;
    },

    async updateLifecycleState(ctx, input) {
      const now = new Date().toISOString();
      const existing = await this.getById(ctx.orgId, input.workerId);
      if (!existing) {
        throw new NotFoundError(`Worker ${input.workerId} not found in org ${ctx.orgId}`);
      }
      if (existing.version !== input.expectedVersion) {
        throw new ConflictError(
          `Worker ${input.workerId} version mismatch (expected ${input.expectedVersion}, actual ${existing.version})`,
        );
      }

      const nextVersion = existing.version + 1;
      await client.db
        .update(digitalWorkers)
        .set({
          lifecycleState: input.nextState,
          version: nextVersion,
          updatedBy: ctx.actorId,
          updatedAt: now,
        })
        .where(
          and(
            eq(digitalWorkers.id, input.workerId),
            eq(digitalWorkers.orgId, ctx.orgId),
            eq(digitalWorkers.version, input.expectedVersion),
          ),
        );

      return {
        ...existing,
        lifecycleState: input.nextState,
        version: nextVersion,
        updatedBy: ctx.actorId,
        updatedAt: now,
      };
    },

    async listJdVersions(orgId, workerId) {
      const rows = await client.db
        .select()
        .from(jobDescriptionVersions)
        .where(
          and(
            eq(jobDescriptionVersions.orgId, orgId),
            eq(jobDescriptionVersions.workerId, workerId),
          ),
        )
        .orderBy(desc(jobDescriptionVersions.versionNumber))
        .all();
      return rows.map(mapJdRow);
    },

    async createJdVersion(ctx, input) {
      const worker = await this.getById(ctx.orgId, input.workerId);
      if (!worker) {
        throw new NotFoundError(`Worker ${input.workerId} not found in org ${ctx.orgId}`);
      }

      const existingVersions = await this.listJdVersions(ctx.orgId, input.workerId);
      const nextVersionNumber = (existingVersions[0]?.versionNumber ?? 0) + 1;
      const jdId = `jd_${randomUUID()}`;
      const now = new Date().toISOString();

      await client.withTransaction(async () => {
        await client.db.insert(jobDescriptionVersions).values({
          id: jdId,
          orgId: ctx.orgId,
          workerId: input.workerId,
          versionNumber: nextVersionNumber,
          mission: input.mission,
          responsibilitiesJson: JSON.stringify(input.responsibilities),
          permittedOutcomesJson: JSON.stringify(input.permittedOutcomes),
          capabilitiesJson: JSON.stringify(input.capabilities),
          escalationPolicy: input.escalationPolicy,
          kpisJson: JSON.stringify(input.kpis),
          policyRefsJson: JSON.stringify(input.policyRefs),
          createdBy: ctx.actorId,
          createdAt: now,
        });

        await client.db
          .update(digitalWorkers)
          .set({
            activeJdVersionId: jdId,
            version: worker.version + 1,
            updatedBy: ctx.actorId,
            updatedAt: now,
          })
          .where(
            and(
              eq(digitalWorkers.id, input.workerId),
              eq(digitalWorkers.orgId, ctx.orgId),
            ),
          );
      });

      return {
        id: jdId,
        orgId: ctx.orgId,
        workerId: input.workerId,
        versionNumber: nextVersionNumber,
        mission: input.mission,
        responsibilities: input.responsibilities,
        permittedOutcomes: input.permittedOutcomes,
        capabilities: input.capabilities,
        escalationPolicy: input.escalationPolicy,
        kpis: input.kpis,
        policyRefs: input.policyRefs,
        createdBy: ctx.actorId,
        createdAt: now,
      };
    },

    async deleteById(orgId, workerId) {
      const existing = await this.getById(orgId, workerId);
      if (!existing) {
        return false;
      }
      await client.db
        .delete(digitalWorkers)
        .where(and(eq(digitalWorkers.orgId, orgId), eq(digitalWorkers.id, workerId)));
      return true;
    },
  };
}
