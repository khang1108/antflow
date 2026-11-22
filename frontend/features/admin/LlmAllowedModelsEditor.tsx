import { useEffect, useState } from 'react';
import { Plus, Save } from 'lucide-react';
import { integrationsApi, type PublicLlmProviderDto } from '@/shared/api/integrationsApi';

interface LlmAllowedModelsEditorProps {
  config: PublicLlmProviderDto;
  onSaved: (updated: PublicLlmProviderDto) => void;
  onCancel: () => void;
}

const inputClass =
  'w-full rounded-lg border border-[#26344c] bg-[#121e34] px-3 py-2 font-mono text-xs text-[#edf3ff] outline-none focus:border-[#9f8cff]';

/**
 * Lets an org admin choose which of a provider's models members may pick for their workers,
 * and which one is the default. Suggestions come from the provider (live) or a curated list.
 */
export function LlmAllowedModelsEditor({ config, onSaved, onCancel }: LlmAllowedModelsEditorProps) {
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [suggestionNote, setSuggestionNote] = useState<string | null>(null);
  const [allowed, setAllowed] = useState<string[]>(config.allowedModels);
  const [defaultModel, setDefaultModel] = useState<string>(config.defaultModel ?? '');
  const [customModel, setCustomModel] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void integrationsApi
      .listLlmProviderModels(config.id)
      .then((res) => {
        if (!active) return;
        setSuggestions(res.models);
        setSuggestionNote(
          res.source === 'live'
            ? 'Models listed by the provider.'
            : `Suggested models${res.liveFetchError ? ` (live list unavailable: ${res.liveFetchError})` : ''}. Add any other model ID your account can access below.`,
        );
      })
      .catch(() => {
        if (active) setSuggestionNote('Could not load model suggestions; add model IDs manually.');
      });
    return () => {
      active = false;
    };
  }, [config.id]);

  const options = Array.from(new Set([...allowed, ...suggestions]));

  const toggle = (modelId: string, checked: boolean) => {
    setAllowed((prev) =>
      checked ? [...prev, modelId] : prev.filter((entry) => entry !== modelId),
    );
    if (!checked && defaultModel === modelId) setDefaultModel('');
  };

  const addCustom = () => {
    const trimmed = customModel.trim();
    if (!trimmed) return;
    setAllowed((prev) => (prev.includes(trimmed) ? prev : [...prev, trimmed]));
    setCustomModel('');
  };

  const handleSave = async () => {
    setError(null);
    setSaving(true);
    try {
      const res = await integrationsApi.updateLlmProvider(config.id, {
        allowedModels: allowed,
        defaultModel: defaultModel || null,
      });
      onSaved(res.provider);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save allowed models.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-3 rounded-lg border border-[#26344c] bg-[#0e1729] p-3">
      {error && (
        <div className="rounded-md border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
          {error}
        </div>
      )}
      {suggestionNote && <p className="text-[11px] text-[#7f92ad]">{suggestionNote}</p>}

      <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
        {options.length === 0 && (
          <p className="text-[11px] text-[#7f92ad]">No models yet — add one below.</p>
        )}
        {options.map((modelId) => (
          <label
            key={modelId}
            className="flex cursor-pointer items-center gap-2 font-mono text-[11px] text-[#c5d3e8]"
          >
            <input
              type="checkbox"
              checked={allowed.includes(modelId)}
              onChange={(e) => toggle(modelId, e.target.checked)}
              className="h-3.5 w-3.5 accent-[#9f8cff]"
            />
            {modelId}
          </label>
        ))}
      </div>

      <div className="flex gap-2">
        <input
          value={customModel}
          onChange={(e) => setCustomModel(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addCustom();
            }
          }}
          placeholder="Add model ID, e.g. us.anthropic.claude-opus-..."
          className={inputClass}
        />
        <button
          type="button"
          onClick={addCustom}
          className="inline-flex items-center gap-1 rounded-md border border-[#2c3f61] bg-[#13223b] px-2.5 text-[11px] font-medium text-[#b4c6e0] hover:bg-[#1b2e4f]"
        >
          <Plus className="h-3 w-3" />
          Add
        </button>
      </div>

      <label className="block space-y-1">
        <span className="text-[11px] font-medium text-[#8898b3]">
          Default model (used by workers that have no model selected)
        </span>
        <select
          value={defaultModel}
          onChange={(e) => setDefaultModel(e.target.value)}
          className={inputClass}
        >
          <option value="">First allowed model</option>
          {allowed.map((modelId) => (
            <option key={modelId} value={modelId}>
              {modelId}
            </option>
          ))}
        </select>
      </label>

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-md border border-[#2c3f61] bg-[#13223b] px-2.5 py-1 text-[11px] font-medium text-[#b4c6e0] hover:bg-[#1b2e4f]"
        >
          Cancel
        </button>
        <button
          type="button"
          disabled={saving}
          onClick={() => void handleSave()}
          className="inline-flex items-center gap-1.5 rounded-md bg-[#8e74f6] px-3 py-1 text-[11px] font-semibold text-white hover:bg-[#7c61ea] disabled:opacity-50"
        >
          <Save className="h-3 w-3" />
          {saving ? 'Saving…' : 'Save allowed models'}
        </button>
      </div>
    </div>
  );
}
