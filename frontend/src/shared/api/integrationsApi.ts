import { z } from 'zod';
import { API_ENDPOINTS } from '@/shared/config/endpoints';
import { httpClient } from '@/shared/auth/authClient';
import type { HttpClient } from './httpClient';

export const LLM_REASONING_EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
export const llmReasoningEffortSchema = z.enum(LLM_REASONING_EFFORTS);
export type LlmReasoningEffortDto = z.infer<typeof llmReasoningEffortSchema>;

export const EFFORT_LABELS: Record<LlmReasoningEffortDto, string> = {
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
};

export interface ModelSelectionDto {
  providerConfigId: string;
  modelId: string;
}

export type LlmProviderTypeDto =
  | 'bedrock'
  | 'openai_compatible'
  | 'openai'
  | 'anthropic'
  | 'google';

export interface PublicLlmProviderDto {
  id: string;
  displayName: string;
  provider: LlmProviderTypeDto;
  baseUrl: string | null;
  awsRegion: string | null;
  hasApiKey: boolean;
  apiKeyHint: string | null;
  defaultModel: string | null;
  allowedModels: string[];
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreateLlmProviderPayload {
  displayName: string;
  provider: LlmProviderTypeDto;
  baseUrl?: string;
  awsRegion?: string;
  apiKey?: string;
  defaultModel?: string;
  allowedModels?: string[];
  isDefault?: boolean;
}

export interface UpdateLlmProviderPayload {
  displayName?: string;
  baseUrl?: string | null;
  awsRegion?: string | null;
  apiKey?: string;
  clearApiKey?: boolean;
  defaultModel?: string | null;
  allowedModels?: string[];
  isDefault?: boolean;
}

export interface BedrockInferenceProfileDto {
  id: string;
  label: string;
}

export interface ListLlmProvidersResponseDto {
  providers: PublicLlmProviderDto[];
  curatedModels: Record<LlmProviderTypeDto, string[]>;
  /** Region -> inference profile IDs callable there; a new Bedrock provider allows all of them. */
  bedrockInferenceProfiles: Record<string, BedrockInferenceProfileDto[]>;
}

/** Secret-blind catalog entry; `models` are exactly the ones an org admin allowed. */
export interface AvailableLlmModelProviderDto {
  id: string;
  displayName: string;
  provider: LlmProviderTypeDto;
  defaultModel: string | null;
  isDefault: boolean;
  models: string[];
}

export interface ListLlmModelsResponseDto {
  models: string[];
  source: 'live' | 'curated';
  liveFetchError?: string;
}

export interface TestLlmConnectionResponseDto {
  ok: boolean;
  latencyMs: number;
  message: string;
}

export interface GitHubAppInstallationDto {
  installationId: string;
  accountLogin: string;
  accountType: string;
  repositorySelection: string;
  permissions: Record<string, string>;
  connectedAt: string;
}

export interface GitHubIntegrationStatusDto {
  configured: boolean;
  mode: 'github_app' | 'pat_fallback' | 'not_connected';
  appSlug?: string;
  fallbackRepo?: string;
  installation?: GitHubAppInstallationDto;
}

export interface GitHubAuthorizedRepoDto {
  id: number;
  name: string;
  fullName: string;
  private: boolean;
  defaultBranch: string;
  htmlUrl: string;
  cloneUrl: string;
  permissions?: Record<string, boolean>;
}

export function createIntegrationsApi(client: HttpClient) {
  return {
    getGitHubStatus: () =>
      client.get<GitHubIntegrationStatusDto>(API_ENDPOINTS.integrations.githubStatus),

    startGitHubInstall: () =>
      client.post<{ installUrl: string }>(API_ENDPOINTS.integrations.githubInstallStart),

    listGitHubRepos: () =>
      client.get<{ repositories: GitHubAuthorizedRepoDto[] }>(
        API_ENDPOINTS.integrations.githubRepos,
      ),

    disconnectGitHub: () =>
      client.delete<void>(API_ENDPOINTS.integrations.githubDisconnect),

    listLlmProviders: () =>
      client.get<ListLlmProvidersResponseDto>(API_ENDPOINTS.integrations.llmProviders),

    listAvailableModels: () =>
      client.get<{ providers: AvailableLlmModelProviderDto[] }>(
        API_ENDPOINTS.integrations.llmAvailableModels,
      ),

    createLlmProvider: (input: CreateLlmProviderPayload) =>
      client.post<{ provider: PublicLlmProviderDto }>(
        API_ENDPOINTS.integrations.llmProviders,
        input,
      ),

    updateLlmProvider: (id: string, input: UpdateLlmProviderPayload) =>
      client.patch<{ provider: PublicLlmProviderDto }>(
        API_ENDPOINTS.integrations.llmProviderDetail(id),
        input,
      ),

    deleteLlmProvider: (id: string) =>
      client.delete<void>(API_ENDPOINTS.integrations.llmProviderDetail(id)),

    listLlmProviderModels: (id: string) =>
      client.get<ListLlmModelsResponseDto>(API_ENDPOINTS.integrations.llmProviderModels(id)),

    testLlmProvider: (id: string, modelId?: string) =>
      client.post<TestLlmConnectionResponseDto>(
        API_ENDPOINTS.integrations.llmProviderTest(id),
        modelId ? { modelId } : {},
      ),
  };
}

export const integrationsApi = createIntegrationsApi(httpClient);
