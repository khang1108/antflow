import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { DatabaseClient } from '../db/client';
import {
  auditRuns,
  containmentActions,
  remediationPolicies,
  rollouts,
  securityFindings,
  securityIncidents,
  securityTargets,
} from '../db/schema';
import type { RequestContext } from '../core/context';
import { ConflictError, NotFoundError } from '../core/errors';
import { targetManifestSchema, type TargetManifest } from '../engine/contracts/types';

export interface TargetDeboardBlockers {
  activeRollouts: number;
  activeContainments: number;
  runningAudits: number;
  inFlightIncidents: number;
}

export interface TargetDeboardSafety {
  targetId: string;
  removable: boolean;
  blockers: TargetDeboardBlockers;
  activePoliciesToRevoke: number;
  historicalIncidentsPreserved: number;
}

export interface DeboardTargetResult {
  deletedTargetId: string;
  policiesRevoked: number;
  findingBranchNames: string[];
}

const ACTIVE_ROLLOUT_STATUSES = ['pending', 'starting', 'canary'] as const;
const ACTIVE_CONTAINMENT_STATUSES = ['pending_approval', 'active'] as const;
const IN_FLIGHT_INCIDENT_STATUSES = [
  'received',
  'triaging',
  'exploiting',
  'contained_remediating',
  'rolling_out',
  'awaiting_approval',
] as const;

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
  /** Inspects active blockers and impact before deboarding an org-scoped target. */
  inspectDeboardSafety(orgId: string, targetId: string): Promise<TargetDeboardSafety | null>;
  /** Transactionally revokes active policies and deletes the security_targets row, preserving history. */
  deboardTarget(ctx: RequestContext, targetId: string, nowIso: string): Promise<DeboardTargetResult>;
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

    async inspectDeboardSafety(orgId, targetId) {
      const existing = await client.db
        .select({ id: securityTargets.id })
        .from(securityTargets)
        .where(and(eq(securityTargets.orgId, orgId), eq(securityTargets.targetId, targetId)))
        .get();
      if (!existing) return null;

      const [
        rolloutRow,
        containmentRow,
        auditRow,
        inFlightRow,
        activePolicyRow,
        totalIncidentRow,
      ] = await Promise.all([
        client.db
          .select({ count: sql<number>`count(*)` })
          .from(rollouts)
          .where(
            and(
              eq(rollouts.orgId, orgId),
              eq(rollouts.targetId, targetId),
              inArray(rollouts.status, [...ACTIVE_ROLLOUT_STATUSES]),
            ),
          )
          .get(),
        client.db
          .select({ count: sql<number>`count(*)` })
          .from(containmentActions)
          .where(
            and(
              eq(containmentActions.orgId, orgId),
              eq(containmentActions.targetId, targetId),
              inArray(containmentActions.status, [...ACTIVE_CONTAINMENT_STATUSES]),
            ),
          )
          .get(),
        client.db
          .select({ count: sql<number>`count(*)` })
          .from(auditRuns)
          .where(
            and(
              eq(auditRuns.orgId, orgId),
              eq(auditRuns.targetId, targetId),
              eq(auditRuns.status, 'running'),
            ),
          )
          .get(),
        client.db
          .select({ count: sql<number>`count(*)` })
          .from(securityIncidents)
          .where(
            and(
              eq(securityIncidents.orgId, orgId),
              eq(securityIncidents.targetId, targetId),
              inArray(securityIncidents.status, [...IN_FLIGHT_INCIDENT_STATUSES]),
            ),
          )
          .get(),
        client.db
          .select({ count: sql<number>`count(*)` })
          .from(remediationPolicies)
          .where(
            and(
              eq(remediationPolicies.orgId, orgId),
              eq(remediationPolicies.targetId, targetId),
              eq(remediationPolicies.status, 'active'),
            ),
          )
          .get(),
        client.db
          .select({ count: sql<number>`count(*)` })
          .from(securityIncidents)
          .where(
            and(eq(securityIncidents.orgId, orgId), eq(securityIncidents.targetId, targetId)),
          )
          .get(),
      ]);

      const blockers: TargetDeboardBlockers = {
        activeRollouts: Number(rolloutRow?.count ?? 0),
        activeContainments: Number(containmentRow?.count ?? 0),
        runningAudits: Number(auditRow?.count ?? 0),
        inFlightIncidents: Number(inFlightRow?.count ?? 0),
      };

      const removable =
        blockers.activeRollouts === 0 &&
        blockers.activeContainments === 0 &&
        blockers.runningAudits === 0 &&
        blockers.inFlightIncidents === 0;

      return {
        targetId,
        removable,
        blockers,
        activePoliciesToRevoke: Number(activePolicyRow?.count ?? 0),
        historicalIncidentsPreserved: Number(totalIncidentRow?.count ?? 0),
      };
    },

    async deboardTarget(ctx, targetId, nowIso) {
      return client.withTransaction(async () => {
        const safety = await this.inspectDeboardSafety(ctx.orgId, targetId);
        if (!safety) {
          throw new NotFoundError(`Target '${targetId}' not found`);
        }
        if (!safety.removable) {
          throw new ConflictError(
            `Target '${targetId}' cannot be removed while rollouts, containments, audits, or incidents are active`,
            safety.blockers,
          );
        }

        const activePolicies = await client.db
          .select({ id: remediationPolicies.id })
          .from(remediationPolicies)
          .where(
            and(
              eq(remediationPolicies.orgId, ctx.orgId),
              eq(remediationPolicies.targetId, targetId),
              eq(remediationPolicies.status, 'active'),
            ),
          );

        if (activePolicies.length > 0) {
          await client.db
            .update(remediationPolicies)
            .set({
              status: 'revoked',
              revokedAt: nowIso,
              revokedBy: ctx.actorId,
              updatedAt: nowIso,
            })
            .where(
              and(
                eq(remediationPolicies.orgId, ctx.orgId),
                eq(remediationPolicies.targetId, targetId),
                eq(remediationPolicies.status, 'active'),
              ),
            );
        }

        const findingBranches = await client.db
          .select({ branchName: securityFindings.branchName })
          .from(securityFindings)
          .innerJoin(securityIncidents, eq(securityFindings.incidentId, securityIncidents.id))
          .where(
            and(
              eq(securityIncidents.orgId, ctx.orgId),
              eq(securityIncidents.targetId, targetId),
            ),
          );

        await client.db
          .delete(securityTargets)
          .where(and(eq(securityTargets.orgId, ctx.orgId), eq(securityTargets.targetId, targetId)));

        return {
          deletedTargetId: targetId,
          policiesRevoked: activePolicies.length,
          findingBranchNames: findingBranches
            .map((r) => r.branchName)
            .filter((b): b is string => typeof b === 'string' && b.length > 0),
        };
      });
    },
  };
}
