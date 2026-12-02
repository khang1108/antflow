import { formatCompletedAt, formatTriggerLabel } from '@/features/watchdog/model/pollHistory';
import type {
  WatchdogPollRunDto
} from '@/shared/api/securityApi';

interface PollHistoryProps {
  history: WatchdogPollRunDto[];
}

export function PollHistory({
  history,
}: PollHistoryProps) {
  return (
    <div
      data-testid="watchdog-history-drawer"
      className="af-subcard space-y-2.5 p-4 text-xs"
    >
      <div className="flex items-center justify-between border-b border-dashed border-[var(--border-subtle-strong)] pb-2">
        <span className="font-semibold text-zinc-200">Recent OSV Poll Runs</span>
        <span className="font-mono text-[0.6875rem] text-zinc-400">
          Latest {history.length} run(s)
        </span>
      </div>

      {history.length === 0 ? (
        <p className="text-zinc-400">No OSV poll runs recorded yet.</p>
      ) : (
        <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)]">
          {history.map((run) => (
            <div
              key={run.id}
              className="flex flex-wrap items-center justify-between gap-2 py-2"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <span className="rounded-full border border-[#2b2b34] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-200">
                  {formatTriggerLabel(run.trigger)}
                </span>
                <span className="truncate font-mono text-[0.72rem] text-zinc-300">
                  {run.targetIds.length > 0 ? run.targetIds.join(', ') : 'All targets'}
                </span>
                {run.truncated && (
                  <span className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-0.5 font-mono text-[0.65rem] text-amber-300">
                    truncated
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 font-mono text-[0.7rem] text-zinc-400 tabular-nums">
                <span>{run.packagesQueried} pkg</span>
                <span>· {run.advisoriesFetched} fetched</span>
                <span>· {run.actionableFound} actionable</span>
                <span className="text-zinc-200">· {run.incidentsOpened} opened</span>
                {run.queuedCount > 0 && (
                  <span className="text-amber-300">· {run.queuedCount} queued</span>
                )}
                <span>· {run.filteredDevOrUncalled} filtered</span>
                <span>· {run.skippedKnown} known</span>
                <span className="text-zinc-400">· {formatCompletedAt(run.completedAt)}</span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
