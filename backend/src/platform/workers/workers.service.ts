import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import type { Clock } from '../../core/security';
import type { DatabaseClient } from '../../db/client';
import { auditEvents, auditRuns, costRecords } from '../../db/schema';
import type { AuditRepository } from '../../core/auditRepository';
import type {
  CapabilityGrantRecord,
  CapabilityGrantRepository,
  CreateCapabilityGrantInput,
} from './capabilityGrant.repository';
import type {
  HumanPrincipalRecord,
  OrganizationRepository,
} from '../auth/organization.repository';
import type { RequestContext } from '../../core/context';
import type {
  JobDescriptionVersionRecord,
  WorkerRecord,
  WorkerRepository,
} from './worker.repository';
import {
  CURRENT_CAPABILITY_POLICY_VERSION,
  createDefaultConnectorCatalog,
  validateAndNormalizeIamGrant,
  type ConnectorCatalogPort,
  type ConnectorCapabilityDescriptor,
  type PlatformGuardrailRule,
} from './workers.capabilities';
import type { LlmProviderService } from '../../integrations/llm/llmProvider.service';
import type { WorkerModelSelectionInput } from '../../integrations/llm/llmProvider.schemas';
import { decodeRuntimeBindingRef, encodeRuntimeBindingRef, type WorkerModelSelection } from './workerProfiles';
import { CORE_WORKER_PROFILES, type CoreWorkerSlug } from '../../workforce/registry';
import type {
  CreateJdVersionBodyInput,
  CreateWorkerInput,
  GrantCapabilitiesBodyInput,
  TransitionWorkerLifecycleInput,
  UpdateWorkerProfileInput,
} from './workers.schemas';
import {
  assertLifecyclePreconditions,
  assertWorkerLifecycleTransition,
} from './workers.stateMachine';

const CORE_ROLE_TITLES: ReadonlySet<string> = new Set(
  CORE_WORKER_PROFILES.map((profile) => profile.roleTitle),
);

const PROFILE_BY_ROLE_TITLE = new Map(
  CORE_WORKER_PROFILES.map((profile) => [profile.roleTitle, profile]),
);

const ROLE_TO_SLUG: Readonly<Record<string, CoreWorkerSlug>> = {
  'threat-intel-analyst': 'threat-intel-analyst',
  intel: 'threat-intel-analyst',
  'triage-hunt-analyst': 'triage-hunt-analyst',
  triage: 'triage-hunt-analyst',
  'recon-threat-modeler': 'recon-threat-modeler',
  recon: 'recon-threat-modeler',
  arbiter: 'arbiter',
  'patch-verification': 'arbiter',
  'trust-gate': 'security-gatekeeper', // legacy cost records
  'security-gatekeeper': 'security-gatekeeper',
  gatekeeper: 'security-gatekeeper',
  'red-team-verifier': 'red-team-verifier',
  red: 'red-team-verifier',
  'patch-engineer': 'patch-engineer',
  'blue-team-engineer': 'patch-engineer',
  blue: 'patch-engineer',
  'containment-officer': 'containment-officer',
  containment: 'containment-officer',
};

const stringArraySchema = z.array(z.string());

function parseStringArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed = stringArraySchema.safeParse(JSON.parse(raw) as unknown);
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

function round6(value: number): number {
  return Math.round(value * 1_000_000) / 1_000_000;
}

function maxIsoTimestamp(a: string | null, b: string | null | undefined): string | null {
  if (!b) return a;
  if (!a) return b;
  const aMs = Date.parse(a);
  const bMs = Date.parse(b);
  if (Number.isFinite(aMs) && Number.isFinite(bMs)) {
    return bMs >= aMs ? b : a;
  }
  return b > a ? b : a;
}

function workerSlugForRoleTitle(roleTitle: string): string {
  const match = PROFILE_BY_ROLE_TITLE.get(roleTitle);
  if (match) return match.slug;
  return (
    roleTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'worker'
  );
}

function normalizeCostRoleToSlug(role: string): string {
  const direct = ROLE_TO_SLUG[role];
  if (direct) return direct;
  const lower = ROLE_TO_SLUG[role.toLowerCase()];
  if (lower) return lower;
  const byTitle = PROFILE_BY_ROLE_TITLE.get(role);
  if (byTitle) return byTitle.slug;
  return role;
}

function createEmptyWorkerMetrics(): WorkerOperationalMetrics {
  return {
    runsCount: 0,
    inputTokens: 0,
    outputTokens: 0,
    estimatedUsd: 0,
    sandboxRuns: 0,
    sandboxMs: 0,
    iamDeniedCount: 0,
    lastActiveAt: null,
  };
}

export interface WorkerOperationalMetrics {
  runsCount: number;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
  sandboxRuns: number;
  sandboxMs: number;
  iamDeniedCount: number;
  lastActiveAt: string | null;
}

export interface WorkerWithMetrics extends WorkerRecord {
  metrics: WorkerOperationalMetrics;
}

export interface WorkerDetailResult {
  worker: WorkerRecord;
  activeJd: JobDescriptionVersionRecord | null;
  jdVersions: JobDescriptionVersionRecord[];
  grants: CapabilityGrantRecord[];
  accountableHuman: Pick<HumanPrincipalRecord, 'id' | 'displayName' | 'email' | 'roles'> | null;
  metrics: WorkerOperationalMetrics;
}

export interface CreateWorkerResult {
  worker: WorkerRecord;
  jdVersion: JobDescriptionVersionRecord;
  grants: CapabilityGrantRecord[];
}

export interface WorkerService {
  getCapabilityCatalog(ctx: RequestContext): Promise<{
    policyVersion: string;
    guardrails: readonly PlatformGuardrailRule[];
    capabilities: ConnectorCapabilityDescriptor[];
  }>;
  listOrgPrincipals(
    ctx: RequestContext,
  ): Promise<Array<Pick<HumanPrincipalRecord, 'id' | 'displayName' | 'email' | 'roles'>>>;
  listWorkers(ctx: RequestContext): Promise<WorkerWithMetrics[]>;
  getWorkerDetail(ctx: RequestContext, workerId: string): Promise<WorkerDetailResult>;
  createWorker(ctx: RequestContext, input: CreateWorkerInput): Promise<CreateWorkerResult>;
  updateWorkerProfile(
    ctx: RequestContext,
    workerId: string,
    input: UpdateWorkerProfileInput,
  ): Promise<WorkerRecord>;
  transitionLifecycle(
    ctx: RequestContext,
    workerId: string,
    input: TransitionWorkerLifecycleInput,
  ): Promise<WorkerRecord>;
  createJdVersion(
    ctx: RequestContext,
    workerId: string,
    input: CreateJdVersionBodyInput,
  ): Promise<JobDescriptionVersionRecord>;
  grantCapabilities(
    ctx: RequestContext,
    workerId: string,
    input: GrantCapabilitiesBodyInput,
  ): Promise<CapabilityGrantRecord[]>;
  revokeCapability(
    ctx: RequestContext,
    workerId: string,
    grantId: string,
  ): Promise<CapabilityGrantRecord>;
  deleteWorker(
    ctx: RequestContext,
    workerId: string,
  ): Promise<{ deletedWorkerId: string }>;
}

export interface WorkerServiceDependencies {
  dbClient: DatabaseClient;
  workerRepo: WorkerRepository;
  grantRepo: CapabilityGrantRepository;
  orgRepo: OrganizationRepository;
  auditRepo: AuditRepository;
  clock: Clock;
  connectorCatalog?: ConnectorCatalogPort;
  llmProviderService?: LlmProviderService;
}

export function createWorkerService(deps: WorkerServiceDependencies): WorkerService {
  const { dbClient, workerRepo, grantRepo, orgRepo, auditRepo, clock, llmProviderService } = deps;
  const connectorCatalog = deps.connectorCatalog ?? createDefaultConnectorCatalog();

  /**
   * Builds the stored runtimeBindingRef. Client-supplied refs contribute only their skillPacks;
   * the model part is either kept from the stored ref (selection undefined), cleared (null) or
   * replaced by a selection checked against the admin-curated allowed models.
   */
  async function buildRuntimeBindingRef(
    ctx: RequestContext,
    input: {
      clientRef: string | null | undefined;
      storedRef: string | null | undefined;
      selection: WorkerModelSelectionInput | null | undefined;
    },
  ): Promise<string | null> {
    let skillPacks = decodeRuntimeBindingRef(input.storedRef)?.skillPacks ?? [];
    if (input.clientRef !== undefined) {
      const fromClient = decodeRuntimeBindingRef(input.clientRef);
      if (input.clientRef !== null && !fromClient) {
        throw new ValidationError('runtimeBindingRef is malformed');
      }
      skillPacks = fromClient?.skillPacks ?? [];
    }

    let model: WorkerModelSelection | undefined;
    if (input.selection === undefined) {
      model = decodeRuntimeBindingRef(input.storedRef)?.model;
    } else if (input.selection !== null) {
      if (!llmProviderService) {
        throw new ValidationError('LLM provider catalog is not available.');
      }
      await llmProviderService.assertSelectableModel(ctx.orgId, input.selection);
      model = {
        providerConfigId: input.selection.providerConfigId,
        modelId: input.selection.modelId,
        ...(input.selection.effort ? { effort: input.selection.effort } : {}),
      };
    }

    if (!model && skillPacks.length === 0) return null;
    return encodeRuntimeBindingRef({ ...(model ? { model } : {}), skillPacks });
  }

  async function requireActivePrincipalInOrg(
    orgId: string,
    principalId: string,
  ): Promise<HumanPrincipalRecord> {
    const principal = await orgRepo.getPrincipalById(orgId, principalId);
    if (!principal || principal.isActive === false) {
      throw new ValidationError(
        `Accountable human '${principalId}' was not found or is inactive in this organization`,
      );
    }
    return principal;
  }

  async function requireWorkerInOrg(orgId: string, workerId: string): Promise<WorkerRecord> {
    const worker = await workerRepo.getById(orgId, workerId);
    if (!worker) {
      throw new NotFoundError(`Worker ${workerId} not found in organization`);
    }
    return worker;
  }

  function resolveValidatedGrants(
    grants: CreateWorkerInput['initialGrants'],
    nowIso: string,
  ): CreateCapabilityGrantInput[] {
    return grants.map((grant) =>
      validateAndNormalizeIamGrant({
        effect: grant.effect,
        actionScope: grant.actionScope,
        resourceScope: grant.resourceScope,
        conditions: grant.conditions,
        expiresAt: grant.expiresAt,
        policyVersion: CURRENT_CAPABILITY_POLICY_VERSION,
        nowIso,
      }),
    );
  }

  async function computeMetricsForWorkers(
    orgId: string,
    workers: readonly WorkerRecord[],
  ): Promise<Map<string, WorkerOperationalMetrics>> {
    const metricsByWorkerId = new Map<string, WorkerOperationalMetrics>();
    if (workers.length === 0) return metricsByWorkerId;

    const singleWorkerId = workers.length === 1 ? workers[0]!.id : null;

    const [orgCostRecords, orgAuditRuns, deniedAuditEvents] = await Promise.all([
      dbClient.db
        .select({
          role: costRecords.role,
          inputTokens: costRecords.inputTokens,
          outputTokens: costRecords.outputTokens,
          estimatedUsd: costRecords.estimatedUsd,
          sandboxRuns: costRecords.sandboxRuns,
          sandboxMs: costRecords.sandboxMs,
          recordedAt: costRecords.recordedAt,
        })
        .from(costRecords)
        .where(eq(costRecords.orgId, orgId))
        .all(),
      dbClient.db
        .select({
          status: auditRuns.status,
          incidentIdsJson: auditRuns.incidentIdsJson,
          inputTokens: auditRuns.inputTokens,
          outputTokens: auditRuns.outputTokens,
          estimatedUsd: auditRuns.estimatedUsd,
          startedAt: auditRuns.startedAt,
          completedAt: auditRuns.completedAt,
        })
        .from(auditRuns)
        .where(eq(auditRuns.orgId, orgId))
        .all(),
      dbClient.db
        .select({
          workerId: auditEvents.workerId,
          occurredAt: auditEvents.occurredAt,
        })
        .from(auditEvents)
        .where(
          singleWorkerId
            ? and(
                eq(auditEvents.orgId, orgId),
                eq(auditEvents.outcome, 'denied'),
                eq(auditEvents.workerId, singleWorkerId),
              )
            : and(eq(auditEvents.orgId, orgId), eq(auditEvents.outcome, 'denied')),
        )
        .all(),
    ]);

    const statsBySlug = new Map<
      string,
      {
        runsCount: number;
        inputTokens: number;
        outputTokens: number;
        estimatedUsd: number;
        sandboxRuns: number;
        sandboxMs: number;
        lastActiveAt: string | null;
      }
    >();

    const addSlugUsage = (
      slug: string,
      delta: {
        runsCount: number;
        inputTokens: number;
        outputTokens: number;
        estimatedUsd: number;
        sandboxRuns: number;
        sandboxMs: number;
        activityAt: string | null;
      },
    ) => {
      const current = statsBySlug.get(slug) ?? {
        runsCount: 0,
        inputTokens: 0,
        outputTokens: 0,
        estimatedUsd: 0,
        sandboxRuns: 0,
        sandboxMs: 0,
        lastActiveAt: null,
      };
      current.runsCount += delta.runsCount;
      current.inputTokens += delta.inputTokens;
      current.outputTokens += delta.outputTokens;
      current.estimatedUsd += delta.estimatedUsd;
      current.sandboxRuns += delta.sandboxRuns;
      current.sandboxMs += delta.sandboxMs;
      current.lastActiveAt = maxIsoTimestamp(current.lastActiveAt, delta.activityAt);
      statsBySlug.set(slug, current);
    };

    for (const row of orgCostRecords) {
      const slug = normalizeCostRoleToSlug(row.role);
      addSlugUsage(slug, {
        runsCount: 1,
        inputTokens: row.inputTokens,
        outputTokens: row.outputTokens,
        estimatedUsd: row.estimatedUsd,
        sandboxRuns: row.sandboxRuns,
        sandboxMs: row.sandboxMs,
        activityAt: row.recordedAt,
      });
    }

    // Only attribute audit_runs with empty incidentIdsJson to Recon; runs with incidents
    // already wrote incident-scoped cost_records so summing both would double-count.
    for (const run of orgAuditRuns) {
      const incidentIds = parseStringArray(run.incidentIdsJson);
      if (incidentIds.length > 0) continue;
      if (
        run.status === 'unsupported_runtime' &&
        run.inputTokens === 0 &&
        run.outputTokens === 0
      ) {
        continue;
      }
      addSlugUsage('recon-threat-modeler', {
        runsCount: 1,
        inputTokens: run.inputTokens,
        outputTokens: run.outputTokens,
        estimatedUsd: run.estimatedUsd ?? 0,
        sandboxRuns: 0,
        sandboxMs: 0,
        activityAt: run.completedAt ?? run.startedAt,
      });
    }

    const deniedByWorkerId = new Map<string, { count: number; lastAt: string | null }>();
    for (const ev of deniedAuditEvents) {
      if (!ev.workerId) continue;
      const current = deniedByWorkerId.get(ev.workerId) ?? { count: 0, lastAt: null };
      current.count += 1;
      current.lastAt = maxIsoTimestamp(current.lastAt, ev.occurredAt);
      deniedByWorkerId.set(ev.workerId, current);
    }

    for (const worker of workers) {
      const slug = workerSlugForRoleTitle(worker.roleTitle);
      const slugStats = statsBySlug.get(slug);
      const deniedStats = deniedByWorkerId.get(worker.id);
      metricsByWorkerId.set(worker.id, {
        runsCount: slugStats?.runsCount ?? 0,
        inputTokens: slugStats?.inputTokens ?? 0,
        outputTokens: slugStats?.outputTokens ?? 0,
        estimatedUsd: round6(slugStats?.estimatedUsd ?? 0),
        sandboxRuns: slugStats?.sandboxRuns ?? 0,
        sandboxMs: slugStats?.sandboxMs ?? 0,
        iamDeniedCount: deniedStats?.count ?? 0,
        lastActiveAt: maxIsoTimestamp(
          slugStats?.lastActiveAt ?? null,
          deniedStats?.lastAt ?? null,
        ),
      });
    }

    return metricsByWorkerId;
  }

  return {
    async getCapabilityCatalog(ctx) {
      return connectorCatalog.listCapabilities(ctx);
    },

    async listOrgPrincipals(ctx) {
      const principals = await orgRepo.listPrincipalsByOrg(ctx.orgId);
      return principals
        .filter((p) => p.isActive !== false)
        .map((p) => ({
          id: p.id,
          displayName: p.displayName,
          email: p.email,
          roles: p.roles,
        }));
    },

    async listWorkers(ctx) {
      const workers = await workerRepo.listByOrg(ctx.orgId);
      const metricsByWorkerId = await computeMetricsForWorkers(ctx.orgId, workers);
      return workers.map((worker) => ({
        ...worker,
        metrics: metricsByWorkerId.get(worker.id) ?? createEmptyWorkerMetrics(),
      }));
    },

    async getWorkerDetail(ctx, workerId) {
      const worker = await requireWorkerInOrg(ctx.orgId, workerId);
      const [jdVersions, grants, principal, metricsByWorkerId] = await Promise.all([
        workerRepo.listJdVersions(ctx.orgId, worker.id),
        grantRepo.listByWorker(ctx.orgId, worker.id),
        orgRepo.getPrincipalById(ctx.orgId, worker.accountableHumanId),
        computeMetricsForWorkers(ctx.orgId, [worker]),
      ]);

      const activeJd =
        jdVersions.find((jd) => jd.id === worker.activeJdVersionId) ??
        jdVersions[0] ??
        null;

      return {
        worker,
        activeJd,
        jdVersions,
        grants,
        accountableHuman: principal
          ? {
              id: principal.id,
              displayName: principal.displayName,
              email: principal.email,
              roles: principal.roles,
            }
          : null,
        metrics: metricsByWorkerId.get(worker.id) ?? createEmptyWorkerMetrics(),
      };
    },

    async createWorker(ctx, input) {
      const nowIso = clock.now().toISOString();
      const accountableHumanId = input.accountableHumanId ?? ctx.actorId;
      await requireActivePrincipalInOrg(ctx.orgId, accountableHumanId);
      const validatedGrants = resolveValidatedGrants(input.initialGrants, nowIso);
      const runtimeBindingRef = await buildRuntimeBindingRef(ctx, {
        clientRef: input.runtimeBindingRef,
        storedRef: null,
        selection: input.modelSelection,
      });

      return dbClient.withTransaction(async () => {
        const { worker, jdVersion } = await workerRepo.createWithInitialJd(ctx, {
          displayName: input.displayName,
          roleTitle: input.roleTitle,
          department: input.department,
          summary: input.summary,
          accentColor: input.accentColor,
          accountableHumanId,
          lifecycleState: 'draft',
          runtimeBindingRef,
          initialJd: input.initialJd,
        });

        const grants = await grantRepo.createMany(ctx, worker.id, validatedGrants);

        await auditRepo.append(ctx, {
          workerId: worker.id,
          action: 'worker.created',
          targetType: 'digital_worker',
          targetId: worker.id,
          outcome: 'success',
          evidence: {
            lifecycleState: worker.lifecycleState,
            jdVersionNumber: jdVersion.versionNumber,
            initialGrantCount: grants.length,
            accountableHumanId,
          },
        });

        return { worker, jdVersion, grants };
      });
    },

    async updateWorkerProfile(ctx, workerId, input) {
      const existing = await requireWorkerInOrg(ctx.orgId, workerId);
      if (existing.lifecycleState === 'retired') {
        throw new ConflictError(`Retired worker ${workerId} cannot be edited`);
      }

      // Core workers are identified by roleTitle; retitling one (or renaming another worker into a
      // core title) would let the pipeline reseed a duplicate with default grants, bypassing
      // suspension and any extra denies.
      if (input.roleTitle !== undefined && input.roleTitle !== existing.roleTitle) {
        if (CORE_ROLE_TITLES.has(existing.roleTitle)) {
          throw new ConflictError(`Core worker role title '${existing.roleTitle}' cannot be changed`);
        }
        if (CORE_ROLE_TITLES.has(input.roleTitle)) {
          throw new ConflictError(`Role title '${input.roleTitle}' is reserved for a core response team worker`);
        }
      }

      if (input.accountableHumanId) {
        await requireActivePrincipalInOrg(ctx.orgId, input.accountableHumanId);
      }

      const runtimeBindingRef =
        input.runtimeBindingRef !== undefined || input.modelSelection !== undefined
          ? await buildRuntimeBindingRef(ctx, {
              clientRef: input.runtimeBindingRef,
              storedRef: existing.runtimeBindingRef,
              selection: input.modelSelection,
            })
          : undefined;

      return dbClient.withTransaction(async () => {
        const updated = await workerRepo.updateProfile(ctx, {
          workerId,
          expectedVersion: input.expectedVersion,
          displayName: input.displayName,
          roleTitle: input.roleTitle,
          department: input.department,
          summary: input.summary,
          accentColor: input.accentColor,
          accountableHumanId: input.accountableHumanId,
          runtimeBindingRef,
        });

        await auditRepo.append(ctx, {
          workerId: updated.id,
          action: 'worker.profile_updated',
          targetType: 'digital_worker',
          targetId: updated.id,
          outcome: 'success',
          evidence: {
            previousVersion: existing.version,
            nextVersion: updated.version,
          },
        });

        return updated;
      });
    },

    async transitionLifecycle(ctx, workerId, input) {
      const existing = await requireWorkerInOrg(ctx.orgId, workerId);
      if (existing.version !== input.expectedVersion) {
        throw new ConflictError(
          `Worker ${workerId} version mismatch (expected ${input.expectedVersion}, actual ${existing.version})`,
        );
      }
      const targetState = assertWorkerLifecycleTransition(
        existing.lifecycleState,
        input.nextState,
      );

      if (targetState === 'qualifying' || targetState === 'active') {
        const [jdVersions, principal, activeGrants] = await Promise.all([
          workerRepo.listJdVersions(ctx.orgId, existing.id),
          orgRepo.getPrincipalById(ctx.orgId, existing.accountableHumanId),
          grantRepo.listActiveByWorker(ctx.orgId, existing.id, clock.now().toISOString()),
        ]);

        const activeJd =
          jdVersions.find((jd) => jd.id === existing.activeJdVersionId) ?? null;

        assertLifecyclePreconditions({
          targetState,
          activeJdMission: activeJd?.mission ?? null,
          accountableHumanActive: Boolean(principal && principal.isActive !== false),
          activeGrantCount: activeGrants.length,
        });
      }

      return dbClient.withTransaction(async () => {
        const updated = await workerRepo.updateLifecycleState(ctx, {
          workerId,
          nextState: targetState,
          expectedVersion: input.expectedVersion,
        });

        await auditRepo.append(ctx, {
          workerId: updated.id,
          action: 'worker.lifecycle_changed',
          targetType: 'digital_worker',
          targetId: updated.id,
          outcome: 'success',
          evidence: {
            fromState: existing.lifecycleState,
            toState: updated.lifecycleState,
            reason: input.reason ?? null,
          },
        });

        return updated;
      });
    },

    async createJdVersion(ctx, workerId, input) {
      const existing = await requireWorkerInOrg(ctx.orgId, workerId);
      if (existing.lifecycleState === 'retired') {
        throw new ConflictError(`Cannot add JD version to retired worker ${workerId}`);
      }

      return dbClient.withTransaction(async () => {
        const jdVersion = await workerRepo.createJdVersion(ctx, {
          workerId,
          mission: input.mission,
          responsibilities: input.responsibilities,
          permittedOutcomes: input.permittedOutcomes,
          capabilities: input.capabilities,
          escalationPolicy: input.escalationPolicy,
          kpis: input.kpis,
          policyRefs: input.policyRefs,
        });

        await auditRepo.append(ctx, {
          workerId,
          action: 'worker.jd_version_created',
          targetType: 'job_description_version',
          targetId: jdVersion.id,
          outcome: 'success',
          evidence: {
            versionNumber: jdVersion.versionNumber,
          },
        });

        return jdVersion;
      });
    },

    async grantCapabilities(ctx, workerId, input) {
      const existing = await requireWorkerInOrg(ctx.orgId, workerId);
      if (existing.lifecycleState === 'retired') {
        throw new ConflictError(`Cannot grant capabilities to retired worker ${workerId}`);
      }

      const validatedGrants = resolveValidatedGrants(input.grants, clock.now().toISOString());

      return dbClient.withTransaction(async () => {
        const created = await grantRepo.createMany(ctx, workerId, validatedGrants);

        await auditRepo.append(ctx, {
          workerId,
          action: 'worker.grants_issued',
          targetType: 'digital_worker',
          targetId: workerId,
          outcome: 'success',
          evidence: {
            grantIds: created.map((g) => g.id),
            scopes: created.map((g) => `${g.actionScope}:${g.resourceScope}`),
          },
        });

        return created;
      });
    },

    async revokeCapability(ctx, workerId, grantId) {
      await requireWorkerInOrg(ctx.orgId, workerId);
      const revokedAt = clock.now().toISOString();

      return dbClient.withTransaction(async () => {
        const revoked = await grantRepo.revoke(ctx, {
          workerId,
          grantId,
          revokedAt,
        });

        await auditRepo.append(ctx, {
          workerId,
          action: 'worker.grant_revoked',
          targetType: 'worker_capability_grant',
          targetId: revoked.id,
          outcome: 'success',
          evidence: {
            actionScope: revoked.actionScope,
            resourceScope: revoked.resourceScope,
            revokedAt: revoked.revokedAt,
          },
        });

        return revoked;
      });
    },

    async deleteWorker(ctx, workerId) {
      const existing = await requireWorkerInOrg(ctx.orgId, workerId);

      return dbClient.withTransaction(async () => {
        const deleted = await workerRepo.deleteById(ctx.orgId, workerId);
        if (!deleted) {
          throw new NotFoundError(`Worker ${workerId} not found in org ${ctx.orgId}`);
        }

        await auditRepo.append(ctx, {
          workerId,
          action: 'worker.deleted',
          targetType: 'digital_worker',
          targetId: workerId,
          outcome: 'success',
          evidence: {
            displayName: existing.displayName,
            lifecycleState: existing.lifecycleState,
          },
        });

        return { deletedWorkerId: workerId };
      });
    },
  };
}
