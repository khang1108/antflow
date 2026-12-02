import {
  type AgentSettingDto
} from '@/shared/api/campaignsApi';
import {
  EFFORT_LABELS,
  LLM_REASONING_EFFORTS,
  type AvailableLlmModelProviderDto,
  type LlmReasoningEffortDto
} from '@/shared/api/integrationsApi';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui/Button';
import { ShieldOff } from 'lucide-react';
import { useState } from 'react';
import { SettingDraft, decodeModelKey, toDraft } from "./settingDraft";

export interface SettingRowControlsProps {
  scopeKey: string;
  saved: AgentSettingDto | undefined;
  inheritLabel: string;
  providers: AvailableLlmModelProviderDto[];
  isOrgAdmin: boolean;
  busy: boolean;
  onSave: (draft: SettingDraft) => Promise<void>;
}

export function SettingRowControls({
  scopeKey,
  saved,
  inheritLabel,
  providers,
  isOrgAdmin,
  busy,
  onSave,
}: SettingRowControlsProps) {
  const initial = toDraft(saved);
  const [draft, setDraft] = useState<SettingDraft | null>(null);
  const current = draft ?? initial;
  const dirty =
    current.modelKey !== initial.modelKey ||
    current.effort !== initial.effort ||
    current.enabled !== initial.enabled;

  const update = (patch: Partial<SettingDraft>) =>
    setDraft((prev) => ({ ...(prev ?? initial), ...patch }));

  const hasSavedUnlisted =
    current.modelKey !== '' &&
    !providers.some((p) => p.models.some((m) => `${p.id}::${m}` === current.modelKey));

  return (
    <div className="flex flex-wrap items-center gap-2">
      <select
        aria-label={`${scopeKey} model`}
        value={current.modelKey}
        disabled={!isOrgAdmin || busy}
        onChange={(e) => update({ modelKey: e.target.value })}
        className="af-capsule-input h-8 max-w-[15rem] py-0 text-[0.72rem]"
      >
        <option value="">{inheritLabel}</option>
        {hasSavedUnlisted && (
          <option value={current.modelKey}>{decodeModelKey(current.modelKey)?.modelId ?? current.modelKey}</option>
        )}
        {providers.map((p) => (
          <optgroup key={p.id} label={`${p.displayName} (${p.provider})`}>
            {p.models.map((m) => (
              <option key={`${p.id}::${m}`} value={`${p.id}::${m}`}>
                {m}
              </option>
            ))}
          </optgroup>
        ))}
      </select>

      <select
        aria-label={`${scopeKey} effort ceiling`}
        value={current.effort}
        disabled={!isOrgAdmin || busy}
        onChange={(e) => update({ effort: e.target.value as LlmReasoningEffortDto | '' })}
        className="af-capsule-input h-8 w-[8.5rem] py-0 text-[0.72rem]"
      >
        <option value="">No ceiling</option>
        {LLM_REASONING_EFFORTS.map((eff) => (
          <option key={eff} value={eff}>
            Cap: {EFFORT_LABELS[eff]}
          </option>
        ))}
      </select>

      <button
        type="button"
        disabled={!isOrgAdmin || busy}
        aria-pressed={current.enabled}
        onClick={() => update({ enabled: !current.enabled })}
        className={cn(
          'inline-flex h-8 items-center gap-1 rounded-full border px-2.5 text-[0.7rem] font-medium transition-colors',
          current.enabled
            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
            : 'border-rose-500/35 bg-rose-500/15 text-rose-300',
          (!isOrgAdmin || busy) && 'cursor-not-allowed opacity-60',
        )}
      >
        {!current.enabled && <ShieldOff className="h-3 w-3" />}
        {current.enabled ? 'Enabled' : 'Disabled'}
      </button>

      {isOrgAdmin && (
        <Button
          size="xs"
          variant={dirty ? 'primary' : 'secondary'}
          disabled={!dirty || busy}
          onClick={() => {
            void onSave(current).then(() => setDraft(null));
          }}
        >
          {busy ? 'Saving…' : 'Save'}
        </Button>
      )}
    </div>
  );
}
