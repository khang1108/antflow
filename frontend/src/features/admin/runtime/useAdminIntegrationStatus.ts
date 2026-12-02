import {
  integrationsApi,
  type BedrockInferenceProfileDto,
  type GitHubIntegrationStatusDto,
  type LlmProviderTypeDto,
  type PublicLlmProviderDto
} from '@/shared/api/integrationsApi';
import { securityApi, type RuntimeStatusDto } from '@/shared/api/securityApi';
import type { Dispatch, SetStateAction } from 'react';
import { useEffect } from 'react';

export function useAdminIntegrationStatus(
  isOrgAdmin: boolean,
  setLlmProviders: Dispatch<SetStateAction<PublicLlmProviderDto[]>>,
  setCuratedModels: Dispatch<SetStateAction<Record<LlmProviderTypeDto, string[]> | null>>,
  setBedrockProfiles: Dispatch<SetStateAction<Record<string, BedrockInferenceProfileDto[]>>>,
  setGithubStatus: Dispatch<SetStateAction<GitHubIntegrationStatusDto | null>>,
  setRuntimeStatus: Dispatch<SetStateAction<RuntimeStatusDto | null>>,
) {
  useEffect(() => {
    if (!isOrgAdmin) return;
    let cancelled = false;

    void integrationsApi
      .listLlmProviders()
      .then((res) => {
        if (!cancelled) {
          setLlmProviders(res.providers);
          setCuratedModels(res.curatedModels);
          setBedrockProfiles(res.bedrockInferenceProfiles);
        }
      })
      .catch(() => {
        // Offline or insufficient permission
      });

    void integrationsApi
      .getGitHubStatus()
      .then((status) => {
        if (!cancelled) {
          setGithubStatus(status);
        }
      })
      .catch(() => {
        // Offline or insufficient permission
      });

    void securityApi
      .getRuntimeStatus()
      .then((status) => {
        if (!cancelled) {
          setRuntimeStatus(status);
        }
      })
      .catch(() => {
        // Offline or insufficient permission
      });

    return () => {
      cancelled = true;
    };
    // These are the original stable useState setters; preserve the existing effect trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOrgAdmin]);
}
