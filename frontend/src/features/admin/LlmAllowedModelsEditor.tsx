import { useEffect, useState } from 'react';
import { Plus, Save } from 'lucide-react';
import { integrationsApi, type PublicLlmProviderDto } from '@/shared/api/integrationsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';

interface LlmAllowedModelsEditorProps {
  config: PublicLlmProviderDto;
  onSaved: (updated: PublicLlmProviderDto) => void;
  onCancel: () => void;
}

const INPUT_CLASS = 'af-capsule-input w-full font-mono';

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
            ? 'Models listed live by the provider.'
            : `Suggested models${res.liveFetchError ? ` (live list unavailable: ${res.liveFetchError})` : ''}. Add any other accessible model ID below.`,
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
    <div className="space-y-3 rounded-2xl border border-[var(--border-subtle-strong)] bg-[#121217] p-4">
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {suggestionNote && <p className="text-[0.75rem] text-zinc-400">{suggestionNote}</p>}

      <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
        {options.length === 0 && (
          <p className="text-[0.75rem] text-zinc-400">No models yet — add one below.</p>
        )}
        {options.map((modelId) => (
          <label
            key={modelId}
            className="flex cursor-pointer items-center gap-2 font-mono text-[0.75rem] text-zinc-300 hover:text-zinc-100"
          >
            <input
              type="checkbox"
              checked={allowed.includes(modelId)}
              onChange={(e) => toggle(modelId, e.target.checked)}
              className="h-3.5 w-3.5 accent-zinc-200"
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
          className={INPUT_CLASS}
        />
        <Button variant="secondary" size="sm" onClick={addCustom}>
          <Plus className="h-3.5 w-3.5" />
          Add
        </Button>
      </div>

      <label className="block space-y-1">
        <span className="text-[0.75rem] font-medium text-zinc-400">
          Default model (used when a team or agent has no override)
        </span>
        <select
          value={defaultModel}
          onChange={(e) => setDefaultModel(e.target.value)}
          className={INPUT_CLASS}
        >
          <option value="">First allowed model</option>
          {allowed.map((modelId) => (
            <option key={modelId} value={modelId}>
              {modelId}
            </option>
          ))}
        </select>
      </label>

      <div className="flex justify-end gap-2 pt-1">
        <Button variant="secondary" size="xs" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" size="xs" disabled={saving} onClick={() => void handleSave()}>
          <Save className="h-3 w-3" />
          {saving ? 'Saving…' : 'Save allowed models'}
        </Button>
      </div>
    </div>
  );
}
