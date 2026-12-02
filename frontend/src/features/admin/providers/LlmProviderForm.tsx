import {
  type BedrockInferenceProfileDto,
  type LlmProviderTypeDto
} from '@/shared/api/integrationsApi';
import { Button } from '@/shared/ui/Button';
import {
  KeyRound,
  Lock
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { type FormEvent } from 'react';
import { LlmModelChoices } from "./LlmModelChoices";

interface LlmProviderFormProps {
  handleAddLlmProvider: (event: FormEvent) => Promise<void>;
  llmDisplayName: string;
  setLlmDisplayName: Dispatch<SetStateAction<string>>;
  INPUT_CLASS: "af-capsule-input w-full";
  llmProviderType: LlmProviderTypeDto;
  setLlmProviderType: Dispatch<SetStateAction<LlmProviderTypeDto>>;
  llmBaseUrl: string;
  setLlmBaseUrl: Dispatch<SetStateAction<string>>;
  llmAwsRegion: string;
  setLlmAwsRegion: Dispatch<SetStateAction<string>>;
  regionProfiles: BedrockInferenceProfileDto[];
  setLlmModelsText: Dispatch<SetStateAction<string>>;
  llmModelsText: string;
  curatedModelsForType: string[];
  parsedLlmModels: string[];
  llmApiKey: string;
  setLlmApiKey: Dispatch<SetStateAction<string>>;
  llmIsDefault: boolean;
  setLlmIsDefault: Dispatch<SetStateAction<boolean>>;
  llmSaving: boolean;
}

export function LlmProviderForm({
  handleAddLlmProvider,
  llmDisplayName,
  setLlmDisplayName,
  INPUT_CLASS,
  llmProviderType,
  setLlmProviderType,
  llmBaseUrl,
  setLlmBaseUrl,
  llmAwsRegion,
  setLlmAwsRegion,
  regionProfiles,
  setLlmModelsText,
  llmModelsText,
  curatedModelsForType,
  parsedLlmModels,
  llmApiKey,
  setLlmApiKey,
  llmIsDefault,
  setLlmIsDefault,
  llmSaving,
}: LlmProviderFormProps) {
  return (
    <form
      onSubmit={handleAddLlmProvider}
      className="disclosure-enter af-subcard space-y-3.5 p-4"
    >
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
        <label className="block space-y-1">
          <span className="text-[0.75rem] font-medium text-zinc-400">Display Name</span>
          <input
            required
            value={llmDisplayName}
            onChange={(e) => setLlmDisplayName(e.target.value)}
            placeholder="e.g. AWS Bedrock Prod"
            className={INPUT_CLASS}
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[0.75rem] font-medium text-zinc-400">Provider Type</span>
          <select
            value={llmProviderType}
            onChange={(e) => setLlmProviderType(e.target.value as LlmProviderTypeDto)}
            className={INPUT_CLASS}
          >
            <option value="openai_compatible">OpenAI-Compatible (LiteLLM / OpenRouter / Ollama / vLLM)</option>
            <option value="bedrock">AWS Bedrock (Bearer Token / IAM)</option>
            <option value="openai">OpenAI Direct</option>
            <option value="anthropic">Anthropic Direct</option>
            <option value="google">Google Gemini</option>
          </select>
        </label>

        {llmProviderType === 'openai_compatible' && (
          <label className="block space-y-1">
            <span className="text-[0.75rem] font-medium text-zinc-400">Base URL</span>
            <input
              required
              type="url"
              value={llmBaseUrl}
              onChange={(e) => setLlmBaseUrl(e.target.value)}
              placeholder="https://openrouter.ai/api/v1"
              className={`${INPUT_CLASS} font-mono`}
            />
          </label>
        )}

        {llmProviderType === 'bedrock' && (
          <label className="block space-y-1">
            <span className="text-[0.75rem] font-medium text-zinc-400">AWS Region</span>
            <input
              value={llmAwsRegion}
              onChange={(e) => setLlmAwsRegion(e.target.value)}
              placeholder="ap-southeast-1"
              className={`${INPUT_CLASS} font-mono`}
            />
          </label>
        )}

        <LlmModelChoices
          llmProviderType={llmProviderType}
          regionProfiles={regionProfiles}
          setLlmModelsText={setLlmModelsText}
          llmAwsRegion={llmAwsRegion}
          llmModelsText={llmModelsText}
          curatedModelsForType={curatedModelsForType}
          parsedLlmModels={parsedLlmModels}
        />
      </div>

      <label className="block space-y-1">
        <span className="flex items-center gap-1.5 text-[0.75rem] font-medium text-zinc-400">
          <Lock className="h-3 w-3 text-emerald-400" />
          API Key / Bearer Token <span className="text-rose-400">*</span>
        </span>
        <input
          type="password"
          autoComplete="new-password"
          value={llmApiKey}
          onChange={(e) => setLlmApiKey(e.target.value)}
          placeholder="sk-... / ABSK..."
          className={`${INPUT_CLASS} font-mono`}
        />
      </label>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 pt-3">
        <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-zinc-300">
          <input
            type="checkbox"
            checked={llmIsDefault}
            onChange={(e) => setLlmIsDefault(e.target.checked)}
            className="h-3.5 w-3.5 accent-zinc-200"
          />
          Set as default provider for organization AI agents
        </label>
        <Button type="submit" variant="primary" disabled={llmSaving}>
          <KeyRound className="h-3.5 w-3.5" />
          {llmSaving ? 'Encrypting…' : 'Save encrypted config'}
        </Button>
      </div>
    </form>
  );
}
