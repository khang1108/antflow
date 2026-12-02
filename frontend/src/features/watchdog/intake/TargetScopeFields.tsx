import type { SecurityTargetSummary } from '@/shared/api/policiesApi';
import type { Dispatch, SetStateAction } from 'react';

interface TargetScopeFieldsProps {
  selectedTargetIds: string[];
  setSelectedTargetIds: Dispatch<SetStateAction<string[]>>;
  targets: SecurityTargetSummary[];
  toggleTargetSelection: (targetId: string) => void;
}

export function TargetScopeFields({
  selectedTargetIds,
  setSelectedTargetIds,
  targets,
  toggleTargetSelection,
}: TargetScopeFieldsProps) {
  return (
    <div className="space-y-1.5" data-testid="target-selector-pills">
      <div className="flex items-center justify-between text-[0.75rem]">
        <span className="font-medium text-zinc-400">Target Scope</span>
        <span className="font-mono text-[0.6875rem] text-zinc-400">
          {selectedTargetIds.length === 0
            ? 'All registered targets'
            : `${selectedTargetIds.length} target(s) selected`}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Target selector">
        <button
          type="button"
          aria-pressed={selectedTargetIds.length === 0}
          onClick={() => setSelectedTargetIds([])}
          className={`rounded-full border px-3 py-1 text-[0.72rem] font-medium transition-colors ${selectedTargetIds.length === 0
            ? 'border-zinc-100 bg-zinc-100 font-semibold text-zinc-950'
            : 'border-[var(--border-input)] bg-[#16161c] text-zinc-400 hover:border-zinc-600 hover:text-zinc-200'
            }`}
        >
          All targets
        </button>
        {targets.map((target) => {
          const active = selectedTargetIds.includes(target.targetId);
          return (
            <button
              key={target.targetId}
              type="button"
              aria-pressed={active}
              onClick={() => toggleTargetSelection(target.targetId)}
              className={`rounded-full border px-3 py-1 font-mono text-[0.72rem] transition-colors ${active
                ? 'border-emerald-400/50 bg-emerald-400/15 font-medium text-emerald-200'
                : 'border-[var(--border-input)] bg-[#16161c] text-zinc-300 hover:border-zinc-600 hover:text-zinc-100'
                }`}
            >
              {target.targetId}
            </button>
          );
        })}
      </div>
    </div>
  );
}
