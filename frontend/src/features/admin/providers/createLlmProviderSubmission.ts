import {
  integrationsApi,
  type BedrockInferenceProfileDto,
  type LlmProviderTypeDto,
  type PublicLlmProviderDto
} from '@/shared/api/integrationsApi';
import type { Dispatch, SetStateAction } from 'react';
import { type FormEvent } from 'react';

export function createLlmProviderSubmission(
  setLlmError: Dispatch<SetStateAction<string | null>>,
  setLlmSaving: Dispatch<SetStateAction<boolean>>,
  parsedLlmModels: string[],
  llmProviderType: LlmProviderTypeDto,
  regionProfiles: BedrockInferenceProfileDto[],
  llmDisplayName: string,
  llmBaseUrl: string,
  llmAwsRegion: string,
  llmApiKey: string,
  llmIsDefault: boolean,
  setLlmApiKey: Dispatch<SetStateAction<string>>,
  setLlmDisplayName: Dispatch<SetStateAction<string>>,
  setLlmBaseUrl: Dispatch<SetStateAction<string>>,
  setLlmModelsText: Dispatch<SetStateAction<string>>,
  setShowLlmForm: Dispatch<SetStateAction<boolean>>,
  setLlmProviders: Dispatch<SetStateAction<PublicLlmProviderDto[]>>,
  setCuratedModels: Dispatch<SetStateAction<Record<LlmProviderTypeDto, string[]> | null>>,
  setBedrockProfiles: Dispatch<SetStateAction<Record<string, BedrockInferenceProfileDto[]>>>,
  showToast: (message: string) => void,
) {
  const handleAddLlmProvider = async (event: FormEvent) => {
    event.preventDefault();
    setLlmError(null);
    setLlmSaving(true);
    try {
      const allowedModels =
        parsedLlmModels.length > 0
          ? parsedLlmModels
          : llmProviderType === 'bedrock'
            ? regionProfiles.map((profile) => profile.id)
            : [];
      const res = await integrationsApi.createLlmProvider({
        displayName: llmDisplayName.trim(),
        provider: llmProviderType,
        baseUrl: llmBaseUrl.trim() || undefined,
        awsRegion: llmProviderType === 'bedrock' ? llmAwsRegion.trim() || undefined : undefined,
        apiKey: llmApiKey.trim() || undefined,
        defaultModel: allowedModels[0],
        allowedModels,
        isDefault: llmIsDefault,
      });
      setLlmApiKey('');
      setLlmDisplayName('');
      setLlmBaseUrl('');
      setLlmModelsText('');
      setShowLlmForm(false);
      const listRes = await integrationsApi.listLlmProviders();
      setLlmProviders(listRes.providers);
      setCuratedModels(listRes.curatedModels);
      setBedrockProfiles(listRes.bedrockInferenceProfiles);
      showToast(`Saved encrypted provider "${res.provider.displayName}"`);
    } catch (err) {
      setLlmError(err instanceof Error ? err.message : 'Failed to save AI provider.');
    } finally {
      setLlmSaving(false);
    }
  };
  return { handleAddLlmProvider };
}
