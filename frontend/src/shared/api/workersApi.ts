import { z } from 'zod';
import { API_ENDPOINTS } from '@/shared/config/endpoints';
import { httpClient } from '@/shared/auth/authClient';
import type { HttpClient } from './httpClient';

export const LLM_REASONING_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export const llmReasoningEffortSchema = z.enum(LLM_REASONING_EFFORTS);
export type LlmReasoningEffortDto = z.infer<typeof llmReasoningEffortSchema>;

/** A pick from GET /integrations/llm/available-models; the backend re-checks it. */
export const workerModelSelectionSchema = z.object({
  providerConfigId: z.string().trim().min(1).max(120),
  modelId: z.string().trim().min(1).max(200),
  effort: llmReasoningEffortSchema.optional(),
});
export type WorkerModelSelectionDto = z.infer<typeof workerModelSelectionSchema>;

/** Reads the model part of a stored runtimeBindingRef (written by the backend). */
export function parseRuntimeBindingModel(
  ref: string | null | undefined,
): WorkerModelSelectionDto | null {
  if (!ref) return null;
  try {
    const parsed = JSON.parse(ref) as { model?: unknown } | null;
    const result = workerModelSelectionSchema.safeParse(parsed?.model);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export const grantEffectSchema = z.enum(['allow', 'require_approval', 'deny']);
export type GrantEffect = z.infer<typeof grantEffectSchema>;

export type WorkerLifecycleStateDto = 'draft' | 'qualifying' | 'active' | 'suspended' | 'retired';

export const restrictiveGrantInputSchema = z.object({
  effect: z.enum(['deny', 'require_approval']),
  actionScope: z.string().trim().min(3).max(120),
  resourceScope: z.string().trim().min(3).max(260),
});
export type RestrictiveGrantInput = z.infer<typeof restrictiveGrantInputSchema>;

export const workerAccentColorSchema = z.enum(['purple', 'teal', 'blue', 'pink']);
export type WorkerAccentColorDto = z.infer<typeof workerAccentColorSchema>;

export const capabilityGrantInputSchema = z.object({
  effect: grantEffectSchema.default('allow'),
  actionScope: z.string().trim().min(3).max(120),
  resourceScope: z.string().trim().min(3).max(260),
  conditions: z.record(z.string(), z.unknown()).default({}),
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
});

export type CapabilityGrantInputDto = z.infer<typeof capabilityGrantInputSchema>;

export const updateWorkerProfilePayloadSchema = z.object({
  expectedVersion: z.number().int().positive(),
  displayName: z.string().trim().min(1).max(80).optional(),
  roleTitle: z.string().trim().min(1).max(100).optional(),
  department: z.string().trim().max(80).optional(),
  summary: z.string().trim().max(500).optional(),
  accentColor: workerAccentColorSchema.optional(),
  accountableHumanId: z.string().trim().min(1).max(120).optional(),
  runtimeBindingRef: z.string().trim().min(1).max(512).nullable().optional(),
  modelSelection: workerModelSelectionSchema.nullable().optional(),
});

export type UpdateWorkerProfilePayload = z.infer<typeof updateWorkerProfilePayloadSchema>;

export interface PlatformGuardrailDto {
  id: string;
  disposition: 'approval_ceiling' | 'hard_deny';
  description: string;
}

export interface ConnectorCapabilityDescriptorDto {
  domain: string;
  connectorId: string;
  connectorLabel: string;
  actionScope: string;
  label: string;
  description: string;
  defaultEffect: GrantEffect;
  maxDelegableEffect: GrantEffect;
  resourceScopeExample: string;
}

export interface CapabilityCatalogResponse {
  policyVersion: string;
  guardrails: PlatformGuardrailDto[];
  capabilities: ConnectorCapabilityDescriptorDto[];
}

export interface OrgPrincipalDto {
  id: string;
  displayName: string;
  email: string;
  roles: string[];
}

export interface WorkerOperationalMetricsDto {
  runsCount: number;
  inputTokens: number;
  outputTokens: number;
  estimatedUsd: number;
  sandboxRuns: number;
  sandboxMs: number;
  iamDeniedCount: number;
  lastActiveAt: string | null;
}

export interface BackendWorkerRecord {
  id: string;
  orgId: string;
  displayName: string;
  roleTitle: string;
  department: string;
  summary: string;
  accentColor: WorkerAccentColorDto;
  accountableHumanId: string;
  lifecycleState: 'draft' | 'qualifying' | 'active' | 'suspended' | 'retired';
  activeJdVersionId: string | null;
  runtimeBindingRef: string | null;
  version: number;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
  metrics?: WorkerOperationalMetricsDto;
}

export interface BackendJdVersionRecord {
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

export interface BackendCapabilityGrantRecord {
  id: string;
  orgId: string;
  workerId: string;
  effect: GrantEffect;
  resourceScope: string;
  actionScope: string;
  conditions: Record<string, unknown>;
  issuerPrincipalId: string;
  policyVersion: string;
  expiresAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface BackendWorkerDetailResponse {
  worker: BackendWorkerRecord;
  activeJd: BackendJdVersionRecord | null;
  jdVersions: BackendJdVersionRecord[];
  grants: BackendCapabilityGrantRecord[];
  accountableHuman: OrgPrincipalDto | null;
  metrics?: WorkerOperationalMetricsDto;
}

export function createWorkersApi(http: HttpClient) {
  return {
    async getCapabilityCatalog(): Promise<CapabilityCatalogResponse> {
      return http.get<CapabilityCatalogResponse>(API_ENDPOINTS.workers.capabilityCatalog);
    },

    async listPrincipals(): Promise<{ principals: OrgPrincipalDto[] }> {
      return http.get<{ principals: OrgPrincipalDto[] }>(API_ENDPOINTS.workers.principals);
    },

    async listWorkers(): Promise<{ workers: BackendWorkerRecord[] }> {
      return http.get<{ workers: BackendWorkerRecord[] }>(API_ENDPOINTS.workers.list);
    },

    async getWorkerDetail(workerId: string): Promise<BackendWorkerDetailResponse> {
      return http.get<BackendWorkerDetailResponse>(API_ENDPOINTS.workers.detail(workerId));
    },

    async updateWorkerProfile(
      workerId: string,
      payload: UpdateWorkerProfilePayload,
    ): Promise<{ worker: BackendWorkerRecord }> {
      const validated = updateWorkerProfilePayloadSchema.parse(payload);
      return http.patch<{ worker: BackendWorkerRecord }>(
        API_ENDPOINTS.workers.updateProfile(workerId),
        validated,
      );
    },

    async transitionLifecycle(
      workerId: string,
      payload: { expectedVersion: number; nextState: WorkerLifecycleStateDto; reason?: string },
    ): Promise<{ worker: BackendWorkerRecord }> {
      return http.post<{ worker: BackendWorkerRecord }>(
        API_ENDPOINTS.workers.transitionLifecycle(workerId),
        payload,
      );
    },

    /** Governance UI only tightens IAM: new grants are limited to deny / require_approval. */
    async addRestrictiveGrant(
      workerId: string,
      grant: RestrictiveGrantInput,
    ): Promise<{ grants: BackendCapabilityGrantRecord[] }> {
      const validated = restrictiveGrantInputSchema.parse(grant);
      return http.post<{ grants: BackendCapabilityGrantRecord[] }>(
        API_ENDPOINTS.workers.grantCapabilities(workerId),
        { grants: [validated] },
      );
    },

    async revokeGrant(
      workerId: string,
      grantId: string,
    ): Promise<{ grant: BackendCapabilityGrantRecord }> {
      return http.post<{ grant: BackendCapabilityGrantRecord }>(
        API_ENDPOINTS.workers.revokeGrant(workerId, grantId),
        {},
      );
    },
  };
}

export const workersApi = createWorkersApi(httpClient);
