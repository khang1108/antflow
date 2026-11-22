import { z } from 'zod';
import { API_ENDPOINTS } from '@/shared/config/endpoints';
import { httpClient } from '@/shared/bridge/authClient';
import type { HttpClient } from './httpClient';

export const grantEffectSchema = z.enum(['allow', 'require_approval', 'deny']);
export type GrantEffect = z.infer<typeof grantEffectSchema>;

export const workerAccentColorSchema = z.enum(['purple', 'teal', 'blue', 'pink']);
export type WorkerAccentColorDto = z.infer<typeof workerAccentColorSchema>;

export const capabilityGrantInputSchema = z.object({
  effect: grantEffectSchema.default('allow'),
  actionScope: z.string().trim().min(3).max(120),
  resourceScope: z.string().trim().min(3).max(260),
  conditions: z.record(z.string(), z.unknown()).default({}),
  expiresAt: z.string().datetime({ offset: true }).nullable().optional(),
});

export const createWorkerApiPayloadSchema = z.object({
  displayName: z.string().trim().min(1).max(80),
  roleTitle: z.string().trim().min(1).max(100),
  department: z.string().trim().max(80).default(''),
  summary: z.string().trim().max(500).default(''),
  accentColor: workerAccentColorSchema.default('purple'),
  accountableHumanId: z.string().trim().min(1).max(120).optional(),
  runtimeBindingRef: z.string().trim().min(1).max(512).nullable().optional(),
  initialJd: z.object({
    mission: z.string().trim().min(1).max(1000),
    responsibilities: z.array(z.string().trim().min(1).max(300)).max(50).default([]),
    permittedOutcomes: z.array(z.string().trim().min(1).max(300)).max(50).default([]),
    capabilities: z.array(z.string().trim().min(1).max(300)).max(50).default([]),
    escalationPolicy: z
      .string()
      .trim()
      .min(1)
      .max(500)
      .default('Escalate to accountable human on policy or approval gate.'),
    kpis: z.array(z.string().trim().min(1).max(300)).max(50).default([]),
    policyRefs: z.array(z.string().trim().min(1).max(300)).max(50).default([]),
  }),
  initialGrants: z.array(capabilityGrantInputSchema).max(25).default([]),
});

export type CreateWorkerApiPayload = z.infer<typeof createWorkerApiPayloadSchema>;
export type CapabilityGrantInputDto = z.infer<typeof capabilityGrantInputSchema>;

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

export interface CreateWorkerApiResponse {
  worker: BackendWorkerRecord;
  jdVersion: BackendJdVersionRecord;
  grants: BackendCapabilityGrantRecord[];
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

    async createWorker(payload: CreateWorkerApiPayload): Promise<CreateWorkerApiResponse> {
      const validated = createWorkerApiPayloadSchema.parse(payload);
      return http.post<CreateWorkerApiResponse>(API_ENDPOINTS.workers.create, validated);
    },

    async deleteWorker(workerId: string): Promise<{ deletedWorkerId: string }> {
      return http.delete<{ deletedWorkerId: string }>(API_ENDPOINTS.workers.delete(workerId));
    },
  };
}

export const workersApi = createWorkersApi(httpClient);
