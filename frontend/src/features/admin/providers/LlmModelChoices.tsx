import {
  type BedrockInferenceProfileDto,
  type LlmProviderTypeDto
} from '@/shared/api/integrationsApi';
import { Button } from '@/shared/ui/Button';
import type { Dispatch, SetStateAction } from 'react';

interface LlmModelChoicesProps {
  llmProviderType: LlmProviderTypeDto;
  regionProfiles: BedrockInferenceProfileDto[];
  setLlmModelsText: Dispatch<SetStateAction<string>>;
  llmAwsRegion: string;
  llmModelsText: string;
  curatedModelsForType: string[];
  parsedLlmModels: string[];
}

export function LlmModelChoices({
  llmProviderType,
  regionProfiles,
  setLlmModelsText,
  llmAwsRegion,
  llmModelsText,
  curatedModelsForType,
  parsedLlmModels,
}: LlmModelChoicesProps) {
  return (
    <label className="block space-y-1.5 md:col-span-2">
      <span className="flex flex-wrap items-center justify-between gap-2 text-[0.75rem] font-medium text-zinc-400">
        <span>Models (one per line or space-separated; first becomes default)</span>
        {llmProviderType === 'bedrock' && regionProfiles.length > 0 && (
          <Button
            variant="secondary"
            size="xs"
            onClick={() =>
              setLlmModelsText(regionProfiles.map((profile) => profile.id).join('\n'))
            }
          >
            Use all {llmAwsRegion.trim() || 'region'} profiles
          </Button>
        )}
      </span>
      <textarea
        rows={4}
        value={llmModelsText}
        onChange={(e) => setLlmModelsText(e.target.value)}
        placeholder={
          llmProviderType === 'bedrock'
            ? (regionProfiles[0]?.id ?? 'global.anthropic.claude-haiku-4-5-20251001-v1:0')
            : (curatedModelsForType[0] ?? 'gpt-4o')
        }
        className="w-full resize-y rounded-2xl border border-[var(--border-input)] bg-[#121217] px-3.5 py-2.5 font-mono text-xs text-zinc-100 placeholder:text-zinc-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300/45 focus-visible:border-zinc-400"
      />
      {llmProviderType !== 'bedrock' && curatedModelsForType.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {curatedModelsForType.map((m) => (
            <button
              key={m}
              type="button"
              onClick={() =>
                setLlmModelsText((prev) =>
                  parsedLlmModels.includes(m) ? prev : `${prev.trim()}\n${m}`.trim(),
                )
              }
              className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400 transition-colors hover:border-zinc-600 hover:text-zinc-100"
            >
              + {m}
            </button>
          ))}
        </div>
      )}
      {parsedLlmModels.length > 0 && (
        <p className="text-[0.6875rem] text-zinc-400">
          {parsedLlmModels.length} model{parsedLlmModels.length > 1 ? 's' : ''} — default:{' '}
          <span className="font-mono text-zinc-300">{parsedLlmModels[0]}</span>
        </p>
      )}
    </label>
  );
}
