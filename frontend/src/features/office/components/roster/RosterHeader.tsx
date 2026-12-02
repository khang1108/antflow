import type { Dispatch, SetStateAction } from 'react';
import { Pin, PinOff } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { openRepoOnboarding } from './rosterActions';

interface RosterHeaderProps {
  headerTitle: string;
  workerCount: number;
  isOrgAdmin: boolean;
  onboardButtonTitle: string;
  pinnedOpen: boolean;
  setPinnedOpen: Dispatch<SetStateAction<boolean>>;
}

export function RosterHeader({
  headerTitle,
  workerCount,
  isOrgAdmin,
  onboardButtonTitle,
  pinnedOpen,
  setPinnedOpen,
}: RosterHeaderProps) {
  return (
    <div className="flex shrink-0 items-center gap-2.5 border-b border-dashed border-[var(--border-subtle-strong)] px-[12px] py-2.5">
      <span
        title={headerTitle}
        aria-label={headerTitle}
        className="af-rail-icon-hit grid h-[38px] w-[38px] shrink-0 place-items-center rounded-full border border-[#2b2b34] bg-[#18181f] font-mono text-[11px] font-semibold text-zinc-100 tabular-nums"
      >
        {workerCount}
      </span>

      <div className="af-rail-reveal flex min-w-0 flex-1 items-center justify-between gap-1.5">
        <div className="min-w-0">
          <h2 className="truncate text-xs font-semibold text-zinc-100">
            {headerTitle}
          </h2>
          <p className="truncate text-[0.6875rem] text-zinc-400">
            Click an agent to inspect
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            disabled={!isOrgAdmin}
            onClick={openRepoOnboarding}
            title={onboardButtonTitle}
            className="inline-flex h-6.5 items-center rounded-full border border-[#2b2b34] bg-[#18181f] px-2.5 text-[11px] font-medium text-zinc-200 transition-colors hover:border-zinc-500 hover:bg-[#22222b] hover:text-zinc-50 disabled:cursor-not-allowed disabled:opacity-45"
          >
            + Add Repo
          </button>
          <button
            type="button"
            onClick={() => setPinnedOpen((prev) => !prev)}
            aria-pressed={pinnedOpen}
            title={pinnedOpen ? 'Unpin roster (auto-collapse)' : 'Pin roster open'}
            aria-label={pinnedOpen ? 'Unpin roster' : 'Pin roster open'}
            className={cn(
              'grid h-6.5 w-6.5 place-items-center rounded-full border transition-colors',
              pinnedOpen
                ? 'border-zinc-500/70 bg-[#23232c] text-zinc-100 hover:border-zinc-400'
                : 'border-transparent text-zinc-400 hover:bg-[#1e1e26] hover:text-zinc-100',
            )}
          >
            {pinnedOpen ? (
              <PinOff className="h-3.5 w-3.5" />
            ) : (
              <Pin className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
