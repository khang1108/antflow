import {
  type AgentSettingDto
} from '@/shared/api/campaignsApi';
import {
  type LlmReasoningEffortDto,
  type ModelSelectionDto
} from '@/shared/api/integrationsApi';

export interface SettingDraft {
  modelKey: string;
  effort: LlmReasoningEffortDto | '';
  enabled: boolean;
}

export function encodeModelKey(model: ModelSelectionDto | null): string {
  return model ? `${model.providerConfigId}::${model.modelId}` : '';
}

export function decodeModelKey(key: string): ModelSelectionDto | null {
  if (!key) return null;
  const sep = key.indexOf('::');
  if (sep <= 0) return null;
  return { providerConfigId: key.slice(0, sep), modelId: key.slice(sep + 2) };
}

export function toDraft(setting: AgentSettingDto | undefined): SettingDraft {
  return {
    modelKey: encodeModelKey(setting?.model ?? null),
    effort: setting?.effort ?? '',
    enabled: setting?.enabled ?? true,
  };
}
