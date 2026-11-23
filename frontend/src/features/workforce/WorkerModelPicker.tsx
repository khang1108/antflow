import type { AvailableLlmModelProviderDto } from '@/shared/api/integrationsApi';
import {
  LLM_REASONING_EFFORTS,
  type LlmReasoningEffortDto,
  type WorkerModelSelectionDto,
} from '@/shared/api/workersApi';
import { cn } from '@/shared/lib/cn';
import { EFFORT_LABELS } from './workerModelSelection';

const OPTION_SEPARATOR = '::';

function encodeOption(providerConfigId: string, modelId: string): string {
  return `${providerConfigId}${OPTION_SEPARATOR}${modelId}`;
}

interface WorkerModelPickerProps {
  /** Admin-curated catalog from GET /integrations/llm/available-models. */
  catalog: readonly AvailableLlmModelProviderDto[];
  /** null = follow the org default provider and model. */
  value: WorkerModelSelectionDto | null;
  onChange: (next: WorkerModelSelectionDto | null) => void;
  inputClassName: string;
  disabled?: boolean;
}

/**
 * Members only pick a model an org admin allowed, plus a reasoning effort. Keys, endpoints
 * and regions live in the admin provider config and never reach this form.
 */
export function WorkerModelPicker({
  catalog,
  value,
  onChange,
  inputClassName,
  disabled,
}: WorkerModelPickerProps) {
  const orgDefault = catalog.find((cfg) => cfg.isDefault);
  const selectedKey = value ? encodeOption(value.providerConfigId, value.modelId) : '';
  // A stored pick the admin has since removed still shows, flagged, so it is not silently lost.
  const selectionMissing =
    value !== null &&
    !catalog.some(
      (cfg) => cfg.id === value.providerConfigId && cfg.models.includes(value.modelId),
    );

  const handleModelChange = (key: string) => {
    if (!key) {
      onChange(null);
      return;
    }
    const separator = key.indexOf(OPTION_SEPARATOR);
    const providerConfigId = key.slice(0, separator);
    const modelId = key.slice(separator + OPTION_SEPARATOR.length);
    onChange({ providerConfigId, modelId, ...(value?.effort ? { effort: value.effort } : {}) });
  };

  const handleEffortChange = (effort: string) => {
    if (!value) return;
    const base = { providerConfigId: value.providerConfigId, modelId: value.modelId };
    onChange(effort ? { ...base, effort: effort as LlmReasoningEffortDto } : base);
  };

  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr]">
      <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
        Model
        <select
          value={selectedKey}
          disabled={disabled}
          onChange={(e) => handleModelChange(e.target.value)}
          className={cn(inputClassName, 'font-mono')}
        >
          <option value="">
            {orgDefault
              ? `Org default (${orgDefault.displayName} · ${orgDefault.defaultModel ?? orgDefault.models[0] ?? '—'})`
              : 'Org default (not configured)'}
          </option>
          {selectionMissing && value && (
            <option value={selectedKey}>{`${value.modelId} (no longer allowed)`}</option>
          )}
          {catalog.map((cfg) => (
            <optgroup key={cfg.id} label={`${cfg.displayName} (${cfg.provider})`}>
              {cfg.models.map((modelId) => (
                <option key={modelId} value={encodeOption(cfg.id, modelId)}>
                  {modelId}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        {catalog.length === 0 && (
          <span className="text-[10px] font-normal text-[#7f92ad]">
            No models available yet — ask an org admin to add a provider and allow models.
          </span>
        )}
        {selectionMissing && (
          <span className="text-[10px] font-normal text-[#fca5a5]">
            This model was removed by an admin; runs will fail until you pick another one.
          </span>
        )}
      </label>

      <label className="flex flex-col gap-1.5 text-[11px] font-semibold text-[#a5b7cd]">
        Reasoning effort
        <select
          value={value?.effort ?? ''}
          disabled={disabled || value === null}
          onChange={(e) => handleEffortChange(e.target.value)}
          className={inputClassName}
        >
          <option value="">Provider default</option>
          {LLM_REASONING_EFFORTS.map((effort) => (
            <option key={effort} value={effort}>
              {EFFORT_LABELS[effort]}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
