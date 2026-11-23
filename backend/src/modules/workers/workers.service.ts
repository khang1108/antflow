import { ConflictError, NotFoundError, ValidationError } from '../../core/errors';
import type { Clock } from '../../core/security';
import type { DatabaseClient } from '../../db/client';
import type { AuditRepository } from '../../repositories/auditRepository';
import type {
  CapabilityGrantRecord,
  CapabilityGrantRepository,
  CreateCapabilityGrantInput,
} from '../../repositories/capabilityGrantRepository';
import type {
  HumanPrincipalRecord,
  OrganizationRepository,
} from '../../repositories/organizationRepository';
import type { RequestContext } from '../../repositories/types';
import type {
  JobDescriptionVersionRecord,
  WorkerRecord,
  WorkerRepository,
} from '../../repositories/workerRepository';
import {
  CURRENT_CAPABILITY_POLICY_VERSION,
  createDefaultConnectorCatalog,
  validateAndNormalizeIamGrant,
  type ConnectorCatalogPort,
  type ConnectorCapabilityDescriptor,
  type PlatformGuardrailRule,
} from './workers.capabilities';
import type { LlmProviderService } from '../integrations/llm/llmProvider.service';
import type { WorkerModelSelectionInput } from '../integrations/llm/llmProvider.schemas';
import {
  CORE_WORKER_PROFILES,
  decodeRuntimeBindingRef,
  encodeRuntimeBindingRef,
  type WorkerModelSelection,
} from '../security-engine/workforce/workerProfiles';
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

export interface WorkerDetailResult {
  worker: WorkerRecord;
  activeJd: JobDescriptionVersionRecord | null;
  jdVersions: JobDescriptionVersionRecord[];
  grants: CapabilityGrantRecord[];
  accountableHuman: Pick<HumanPrincipalRecord, 'id' | 'displayName' | 'email' | 'roles'> | null;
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
  listWorkers(ctx: RequestContext): Promise<WorkerRecord[]>;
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
      return workerRepo.listByOrg(ctx.orgId);
    },

    async getWorkerDetail(ctx, workerId) {
      const worker = await requireWorkerInOrg(ctx.orgId, workerId);
      const [jdVersions, grants, principal] = await Promise.all([
        workerRepo.listJdVersions(ctx.orgId, worker.id),
        grantRepo.listByWorker(ctx.orgId, worker.id),
        orgRepo.getPrincipalById(ctx.orgId, worker.accountableHumanId),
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
