import {
  type PublicLlmProviderDto,
  type TestLlmConnectionResponseDto
} from '@/shared/api/integrationsApi';
import { Button } from '@/shared/ui/Button';
import type { Dispatch, SetStateAction } from 'react';

interface LlmConnectionProbeProps {
  cfg: PublicLlmProviderDto;
  testModelFor: Record<string, string>;
  setTestModelFor: Dispatch<SetStateAction<Record<string, string>>>;
  isTesting: boolean;
  handleTestLlmProvider: (id: string) => Promise<void>;
  testRes: TestLlmConnectionResponseDto | undefined;
}

export function LlmConnectionProbe({ cfg, testModelFor, setTestModelFor, isTesting, handleTestLlmProvider, testRes }: LlmConnectionProbeProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
      <div className="flex flex-wrap items-center gap-2">
        {cfg.allowedModels.length > 0 && (
          <select
            aria-label={`Test model for ${cfg.displayName}`}
            value={testModelFor[cfg.id] ?? cfg.defaultModel ?? cfg.allowedModels[0]}
            onChange={(e) =>
              setTestModelFor((prev) => ({ ...prev, [cfg.id]: e.target.value }))
            }
            className="af-capsule-select h-7.5 max-w-[280px] font-mono text-[0.75rem] text-zinc-300"
          >
            {cfg.allowedModels.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>
        )}
        <Button
          variant="secondary"
          size="xs"
          disabled={isTesting}
          onClick={() => void handleTestLlmProvider(cfg.id)}
        >
          {isTesting ? 'Testing…' : 'Test Connection'}
        </Button>
      </div>

      {testRes && (
        <span
          className={`font-mono text-[0.75rem] tabular-nums ${testRes.ok ? 'text-emerald-400' : 'text-rose-400'
            }`}
        >
          {testRes.message} ({testRes.latencyMs}ms)
        </span>
      )}
    </div>
  );
}
