import type { OfficeWorker } from '../../model/types';
import { OFFICE_STATUS_META } from '../../model/tokens';

export function InspectorCurrentActivity({ worker }: { worker: OfficeWorker; }) {
  return (
    <div className="af-subcard p-3.5">
      <span className="text-[0.6875rem] font-medium tracking-wide text-zinc-400 uppercase">
        Current Activity
      </span>
      {worker.activeTaskTitle ? (
        <div className="mt-1.5">
          <p className="text-xs font-medium text-zinc-100">
            {worker.activeTaskTitle}
          </p>
          {worker.activeTaskId && (
            <p className="mt-0.5 font-mono text-[0.6875rem] text-zinc-400">
              {worker.activeTaskId}
            </p>
          )}
          {worker.activityLabel && (
            <p className="mt-1 text-[0.75rem] text-zinc-300">{worker.activityLabel}</p>
          )}
        </div>
      ) : (
        <p
          className={`mt-1.5 text-[0.75rem] ${worker.status !== 'idle' && worker.activityLabel
            ? 'font-medium text-zinc-200'
            : 'text-zinc-400'
            }`}
        >
          {worker.activityLabel || 'Ready at workstation.'}
        </p>
      )}
      {worker.errorMessage && (
        <p className="mt-2 rounded-2xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-[0.75rem] text-rose-300">
          {worker.errorMessage}
        </p>
      )}
    </div>
  );
}

export function InspectorRecentActivity({ worker }: { worker: OfficeWorker; }) {
  return (
    <div className="af-subcard p-3.5">
      <h3 className="text-[0.6875rem] font-medium tracking-wide text-zinc-400 uppercase">
        Recent Activity ({worker.recentEvents.length})
      </h3>
      {worker.recentEvents.length === 0 ? (
        <p className="mt-2 text-[0.75rem] text-zinc-400">
          {worker.status !== 'idle' && worker.activityLabel
            ? `${worker.activityLabel}. Per-agent stream events appear here as turns run.`
            : 'No runtime events recorded yet. Status changes appear here when delivered.'}
        </p>
      ) : (
        <ul className="mt-2.5 space-y-2">
          {worker.recentEvents.slice(0, 8).map((ev) => (
            <li
              key={ev.id}
              className="border-l-2 border-[#2b2b34] pl-2.5 text-[0.75rem]"
            >
              <div className="flex items-center justify-between gap-1 text-[0.6875rem] text-zinc-400">
                <span className="font-medium text-zinc-200">
                  {OFFICE_STATUS_META[ev.status].label}
                </span>
                <span className="tabular-nums">
                  {new Date(ev.timestamp).toLocaleTimeString([], {
                    hour: '2-digit',
                    minute: '2-digit',
                    second: '2-digit',
                  })}
                </span>
              </div>
              <p className="text-zinc-400">{ev.summary}</p>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
