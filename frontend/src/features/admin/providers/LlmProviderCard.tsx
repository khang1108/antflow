import {
  type PublicLlmProviderDto,
  type TestLlmConnectionResponseDto
} from '@/shared/api/integrationsApi';
import { Button } from '@/shared/ui/Button';
import {
  KeyRound,
  Lock,
  Star,
  Trash2
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';
import { type FormEvent } from 'react';
import { LlmAllowedModelsEditor } from "../LlmAllowedModelsEditor";
import { LlmConnectionProbe } from "./LlmConnectionProbe";

interface LlmProviderCardProps {
  cfg: PublicLlmProviderDto;
  setRotatedKeyValue: Dispatch<SetStateAction<string>>;
  setRotatingKeyFor: Dispatch<SetStateAction<string | null>>;
  rotatingKeyFor: string | null;
  setEditingModelsFor: Dispatch<SetStateAction<string | null>>;
  editingModelsFor: string | null;
  handleSetDefaultLlmProvider: (id: string) => Promise<void>;
  handleDeleteLlmProvider: (id: string) => Promise<void>;
  handleRotateLlmKey: (event: FormEvent, id: string) => Promise<void>;
  rotatedKeyValue: string;
  INPUT_CLASS: "af-capsule-input w-full";
  rotatingKeySaving: boolean;
  setLlmProviders: Dispatch<SetStateAction<PublicLlmProviderDto[]>>;
  testModelFor: Record<string, string>;
  setTestModelFor: Dispatch<SetStateAction<Record<string, string>>>;
  isTesting: boolean;
  handleTestLlmProvider: (id: string) => Promise<void>;
  testRes: TestLlmConnectionResponseDto | undefined;
}

export function LlmProviderCard({
  cfg,
  setRotatedKeyValue,
  setRotatingKeyFor,
  rotatingKeyFor,
  setEditingModelsFor,
  editingModelsFor,
  handleSetDefaultLlmProvider,
  handleDeleteLlmProvider,
  handleRotateLlmKey,
  rotatedKeyValue,
  INPUT_CLASS,
  rotatingKeySaving,
  setLlmProviders,
  testModelFor,
  setTestModelFor,
  isTesting,
  handleTestLlmProvider,
  testRes,
}: LlmProviderCardProps) {
  return (
    <article
      key={cfg.id}
      className="af-subcard space-y-3 p-4 text-xs"
    >
      {/* Header row */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <strong className="text-sm font-semibold text-zinc-100">
              {cfg.displayName}
            </strong>
            <span className="rounded-full border border-[var(--border-input)] bg-[#121217] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
              {cfg.provider}
            </span>
            {cfg.isDefault && (
              <span className="inline-flex items-center gap-1 text-[0.75rem] font-medium text-emerald-400">
                <Star className="h-3 w-3" /> Default
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[0.75rem] text-zinc-400">
            {cfg.apiKeyHint && <span>Key {cfg.apiKeyHint}</span>}
            {cfg.baseUrl && <span>{cfg.baseUrl}</span>}
            {cfg.awsRegion && <span>Region {cfg.awsRegion}</span>}
            {cfg.defaultModel && <span>Default {cfg.defaultModel}</span>}
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-1.5">
          <Button
            variant="secondary"
            size="xs"
            onClick={() => {
              setRotatedKeyValue('');
              setRotatingKeyFor((prev) => (prev === cfg.id ? null : cfg.id));
            }}
          >
            <KeyRound className="h-3 w-3" />
            {rotatingKeyFor === cfg.id ? 'Cancel' : 'Rotate key'}
          </Button>
          <Button
            variant="secondary"
            size="xs"
            onClick={() =>
              setEditingModelsFor((prev) => (prev === cfg.id ? null : cfg.id))
            }
          >
            {editingModelsFor === cfg.id ? 'Close models' : 'Allowed models'}
          </Button>
          {!cfg.isDefault && (
            <Button
              variant="ghost"
              size="xs"
              onClick={() => void handleSetDefaultLlmProvider(cfg.id)}
            >
              Set default
            </Button>
          )}
          <Button
            variant="danger"
            size="xs"
            onClick={() => void handleDeleteLlmProvider(cfg.id)}
          >
            <Trash2 className="h-3 w-3" />
            Remove
          </Button>
        </div>
      </div>

      {/* Allowed models chips */}
      {cfg.allowedModels.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {cfg.allowedModels.map((modelId) => (
            <span
              key={modelId}
              className="rounded-full border border-[var(--border-input)] bg-[#121217] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-300"
            >
              {modelId}
            </span>
          ))}
        </div>
      ) : (
        <p className="text-[0.75rem] text-amber-400">
          No models allowed yet — members cannot select this provider for their agents.
        </p>
      )}

      {/* Inline key rotation */}
      {rotatingKeyFor === cfg.id && (
        <form
          onSubmit={(event) => void handleRotateLlmKey(event, cfg.id)}
          className="disclosure-enter flex flex-wrap gap-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3"
        >
          <input
            type="password"
            autoComplete="new-password"
            required
            autoFocus
            value={rotatedKeyValue}
            onChange={(e) => setRotatedKeyValue(e.target.value)}
            placeholder="Paste new API key / bearer token"
            className={`${INPUT_CLASS} min-w-56 flex-1 font-mono`}
          />
          <Button type="submit" variant="primary" size="sm" disabled={rotatingKeySaving}>
            <Lock className="h-3 w-3" />
            {rotatingKeySaving ? 'Encrypting…' : 'Save key'}
          </Button>
        </form>
      )}

      {/* Inline allowed models editor */}
      {editingModelsFor === cfg.id && (
        <div className="disclosure-enter border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
          <LlmAllowedModelsEditor
            config={cfg}
            onCancel={() => setEditingModelsFor(null)}
            onSaved={(updated) => {
              setLlmProviders((prev) =>
                prev.map((entry) => (entry.id === updated.id ? updated : entry)),
              );
              setEditingModelsFor(null);
            }}
          />
        </div>
      )}

      {/* Connection probe footer */}
      <LlmConnectionProbe
        cfg={cfg}
        testModelFor={testModelFor}
        setTestModelFor={setTestModelFor}
        isTesting={isTesting}
        handleTestLlmProvider={handleTestLlmProvider}
        testRes={testRes}
      />
    </article>
  );
}
