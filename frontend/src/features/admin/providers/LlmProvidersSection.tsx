import {
  type BedrockInferenceProfileDto,
  type PublicLlmProviderDto,
  type TestLlmConnectionResponseDto
} from '@/shared/api/integrationsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import {
  Plus
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { type FormEvent } from 'react';
import { LlmProviderCard } from "./LlmProviderCard";
import { LlmProviderForm } from "./LlmProviderForm";
import type { useLlmProviderForm } from './useLlmProviderForm';

interface LlmProvidersSectionProps {
  form: ReturnType<typeof useLlmProviderForm>;
  llmError: string | null;
  handleAddLlmProvider: (event: FormEvent) => Promise<void>;
  INPUT_CLASS: "af-capsule-input w-full";
  regionProfiles: BedrockInferenceProfileDto[];
  curatedModelsForType: string[];
  parsedLlmModels: string[];
  llmProviders: PublicLlmProviderDto[];
  llmTestResults: Record<string, TestLlmConnectionResponseDto>;
  testingProviderId: string | null;
  setRotatedKeyValue: Dispatch<SetStateAction<string>>;
  setRotatingKeyFor: Dispatch<SetStateAction<string | null>>;
  rotatingKeyFor: string | null;
  setEditingModelsFor: Dispatch<SetStateAction<string | null>>;
  editingModelsFor: string | null;
  handleSetDefaultLlmProvider: (id: string) => Promise<void>;
  handleDeleteLlmProvider: (id: string) => Promise<void>;
  handleRotateLlmKey: (event: FormEvent, id: string) => Promise<void>;
  rotatedKeyValue: string;
  rotatingKeySaving: boolean;
  setLlmProviders: Dispatch<SetStateAction<PublicLlmProviderDto[]>>;
  testModelFor: Record<string, string>;
  setTestModelFor: Dispatch<SetStateAction<Record<string, string>>>;
  handleTestLlmProvider: (id: string) => Promise<void>;
}

export function LlmProvidersSection({
  form,
  llmError,
  handleAddLlmProvider,
  INPUT_CLASS,
  regionProfiles,
  curatedModelsForType,
  parsedLlmModels,
  llmProviders,
  llmTestResults,
  testingProviderId,
  setRotatedKeyValue,
  setRotatingKeyFor,
  rotatingKeyFor,
  setEditingModelsFor,
  editingModelsFor,
  handleSetDefaultLlmProvider,
  handleDeleteLlmProvider,
  handleRotateLlmKey,
  rotatedKeyValue,
  rotatingKeySaving,
  setLlmProviders,
  testModelFor,
  setTestModelFor,
  handleTestLlmProvider,
}: LlmProvidersSectionProps) {
  return (
    <section className="af-island space-y-4 p-5">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-[var(--border-subtle-strong)] pb-3.5">
        <div>
          <h2 className="text-sm font-semibold text-zinc-100">AI Model Providers</h2>
          <p className="mt-0.5 text-[0.75rem] text-zinc-400">
            Credentials are encrypted at rest and never exposed to AI agents or browser state.
          </p>
        </div>
        <Button
          variant={form.showLlmForm ? 'secondary' : 'primary'}
          size="sm"
          onClick={() => form.setShowLlmForm((prev) => !prev)}
        >
          <Plus className="h-3.5 w-3.5" />
          {form.showLlmForm ? 'Close' : 'Add Provider'}
        </Button>
      </div>

      {llmError && <InlineAlert tone="danger">{llmError}</InlineAlert>}

      {form.showLlmForm && (
        <LlmProviderForm
          handleAddLlmProvider={handleAddLlmProvider}
          llmDisplayName={form.llmDisplayName}
          setLlmDisplayName={form.setLlmDisplayName}
          INPUT_CLASS={INPUT_CLASS}
          llmProviderType={form.llmProviderType}
          setLlmProviderType={form.setLlmProviderType}
          llmBaseUrl={form.llmBaseUrl}
          setLlmBaseUrl={form.setLlmBaseUrl}
          llmAwsRegion={form.llmAwsRegion}
          setLlmAwsRegion={form.setLlmAwsRegion}
          regionProfiles={regionProfiles}
          setLlmModelsText={form.setLlmModelsText}
          llmModelsText={form.llmModelsText}
          curatedModelsForType={curatedModelsForType}
          parsedLlmModels={parsedLlmModels}
          llmApiKey={form.llmApiKey}
          setLlmApiKey={form.setLlmApiKey}
          llmIsDefault={form.llmIsDefault}
          setLlmIsDefault={form.setLlmIsDefault}
          llmSaving={form.llmSaving}
        />
      )}

      {llmProviders.length === 0 ? (
        <p className="af-subcard border-dashed px-4 py-6 text-center text-xs text-zinc-400">
          No AI providers configured yet. Click <strong className="text-zinc-300">Add Provider</strong> to store organization API keys and allow-listed models.
        </p>
      ) : (
        <div className="space-y-3">
          {llmProviders.map((cfg) => {
            const testRes = llmTestResults[cfg.id];
            const isTesting = testingProviderId === cfg.id;
            return (
              <LlmProviderCard
                key={cfg.id}
                cfg={cfg}
                setRotatedKeyValue={setRotatedKeyValue}
                setRotatingKeyFor={setRotatingKeyFor}
                rotatingKeyFor={rotatingKeyFor}
                setEditingModelsFor={setEditingModelsFor}
                editingModelsFor={editingModelsFor}
                handleSetDefaultLlmProvider={handleSetDefaultLlmProvider}
                handleDeleteLlmProvider={handleDeleteLlmProvider}
                handleRotateLlmKey={handleRotateLlmKey}
                rotatedKeyValue={rotatedKeyValue}
                INPUT_CLASS={INPUT_CLASS}
                rotatingKeySaving={rotatingKeySaving}
                setLlmProviders={setLlmProviders}
                testModelFor={testModelFor}
                setTestModelFor={setTestModelFor}
                isTesting={isTesting}
                handleTestLlmProvider={handleTestLlmProvider}
                testRes={testRes}
              />
            );
          })}
        </div>
      )}
    </section>
  );
}
