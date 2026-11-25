import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client';
import { securityTargets } from '../db/schema';
import type { RequestContext } from '../core/context';
import { targetManifestSchema, type TargetManifest } from '../engine/contracts/types';

export interface SecurityTargetRecord {
  id: string;
  orgId: string;
  targetId: string;
  displayName: string;
  repoRef: string;
  githubRepo: string | null;
  baseBranch: string;
  ownerPrincipalId: string;
  auditSchedule: TargetManifest['auditSchedule'];
  manifest: TargetManifest;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateSecurityTargetInput {
  manifest: TargetManifest;
  ownerPrincipalId: string;
  nowIso: string;
}

export interface SecurityTargetsRepository {
  create(ctx: RequestContext, input: CreateSecurityTargetInput): Promise<SecurityTargetRecord>;
  getByTargetId(orgId: string, targetId: string): Promise<SecurityTargetRecord | null>;
  listByOrg(orgId: string): Promise<SecurityTargetRecord[]>;
  /** Every registered target across orgs, for system jobs (watchdog, audit scheduler) only. */
  listAll(): Promise<SecurityTargetRecord[]>;
  /** Replaces the stored manifest snapshot (and its denormalized columns) of a registered target. */
  updateManifest(orgId: string, targetId: string, manifest: TargetManifest, nowIso: string): Promise<SecurityTargetRecord | null>;
  /** Updates the persisted audit schedule column and manifest snapshot for an org-scoped target. */
  updateAuditSchedule(
    orgId: string,
    targetId: string,
    schedule: TargetManifest['auditSchedule'],
    nowIso: string,
  ): Promise<SecurityTargetRecord | null>;
}

function mapRow(row: typeof securityTargets.$inferSelect): SecurityTargetRecord {
  const manifest = targetManifestSchema.parse(JSON.parse(row.manifestJson));
  const auditSchedule = targetManifestSchema.shape.auditSchedule.catch(manifest.auditSchedule).parse(row.auditSchedule);
  return {
    id: row.id,
    orgId: row.orgId,
    targetId: row.targetId,
    displayName: row.displayName,
    repoRef: row.repoRef,
    githubRepo: row.githubRepo,
    baseBranch: row.baseBranch,
    ownerPrincipalId: row.ownerPrincipalId,
    auditSchedule,
    manifest,
    createdBy: row.createdBy,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createSecurityTargetsRepository(client: DatabaseClient): SecurityTargetsRepository {
  return {
    async create(ctx, input) {
      const id = `tgt_${randomUUID()}`;
      await client.db.insert(securityTargets).values({
        id,
        orgId: ctx.orgId,
        targetId: input.manifest.targetId,
        displayName: input.manifest.displayName,
        repoRef: input.manifest.repoRef,
        githubRepo: input.manifest.githubRepo ?? null,
        baseBranch: input.manifest.baseBranch,
        ownerPrincipalId: input.ownerPrincipalId,
        manifestJson: JSON.stringify(input.manifest),
        auditSchedule: input.manifest.auditSchedule,
        createdBy: ctx.actorId,
        createdAt: input.nowIso,
        updatedAt: input.nowIso,
      });
      const row = await client.db
        .select()
        .from(securityTargets)
        .where(and(eq(securityTargets.orgId, ctx.orgId), eq(securityTargets.id, id)))
        .get();
      return mapRow(row!);
    },

    async getByTargetId(orgId, targetId) {
      const row = await client.db
        .select()
        .from(securityTargets)
        .where(and(eq(securityTargets.orgId, orgId), eq(securityTargets.targetId, targetId)))
        .get();
      return row ? mapRow(row) : null;
    },

    async updateManifest(orgId, targetId, manifest, nowIso) {
      await client.db
        .update(securityTargets)
        .set({
          displayName: manifest.displayName,
          repoRef: manifest.repoRef,
          githubRepo: manifest.githubRepo ?? null,
          baseBranch: manifest.baseBranch,
          manifestJson: JSON.stringify(manifest),
          auditSchedule: manifest.auditSchedule,
          updatedAt: nowIso,
        })
        .where(and(eq(securityTargets.orgId, orgId), eq(securityTargets.targetId, targetId)));
      return this.getByTargetId(orgId, targetId);
    },

    async updateAuditSchedule(orgId, targetId, schedule, nowIso) {
      const existing = await this.getByTargetId(orgId, targetId);
      if (!existing) return null;
      const nextManifest: TargetManifest = { ...existing.manifest, auditSchedule: schedule };
      await client.db
        .update(securityTargets)
        .set({
          auditSchedule: schedule,
          manifestJson: JSON.stringify(nextManifest),
          updatedAt: nowIso,
        })
        .where(and(eq(securityTargets.orgId, orgId), eq(securityTargets.targetId, targetId)));
      return this.getByTargetId(orgId, targetId);
    },

    async listByOrg(orgId) {
      const rows = await client.db
        .select()
        .from(securityTargets)
        .where(eq(securityTargets.orgId, orgId))
        .orderBy(asc(securityTargets.targetId));
      return rows.map(mapRow);
    },

    async listAll() {
      const rows = await client.db
        .select()
        .from(securityTargets)
        .orderBy(asc(securityTargets.orgId), asc(securityTargets.targetId));
      return rows.map(mapRow);
    },
  };
}
