import { useState } from 'react';
import { Activity, ChevronDown, ChevronUp } from 'lucide-react';
import { OFFICE_STATUS_META } from '../model/tokens';
import type { OfficeActivityEntry } from '../model/types';

interface OfficeActivityDrawerProps {
  events: readonly OfficeActivityEntry[];
  onSelectWorker: (workerId: string) => void;
}

export function OfficeActivityDrawer({
  events,
  onSelectWorker,
}: OfficeActivityDrawerProps) {
  const [expanded, setExpanded] = useState(false);
  const latest = events[0];

  return (
    <div className="pointer-events-auto absolute bottom-3 left-1/2 z-20 w-[min(92vw,34rem)] -translate-x-1/2 overflow-hidden rounded-xl border border-[#26344c] bg-[#0e1729]/92 text-[#edf3ff] shadow-2xl backdrop-blur">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between gap-3 px-3.5 py-2 text-left transition-colors hover:bg-[#17243a]/70"
      >
        <div className="flex min-w-0 items-center gap-2">
          <Activity className="h-3.5 w-3.5 shrink-0 text-[#60a5fa]" />
          <span className="text-[11px] font-bold text-[#edf3ff]">
            Activity ({events.length})
          </span>
          {latest ? (
            <span className="truncate text-[11px] text-[#8898b3]">
              · <strong className="text-[#edf3ff]">{latest.workerName}</strong>:{' '}
              {latest.summary}
            </span>
          ) : (
            <span className="truncate text-[11px] text-[#8898b3]">
              · Waiting for runtime events…
            </span>
          )}
        </div>
        {expanded ? (
          <ChevronDown className="h-4 w-4 shrink-0 text-[#8898b3]" />
        ) : (
          <ChevronUp className="h-4 w-4 shrink-0 text-[#8898b3]" />
        )}
      </button>

      {expanded && (
        <div className="max-h-48 overflow-y-auto border-t border-[#1c2a42] px-3 py-2">
          {events.length === 0 ? (
            <p className="py-4 text-center text-[11px] text-[#8898b3]">
              No activity recorded yet.
            </p>
          ) : (
            <ul className="space-y-1.5">
              {events.map((ev) => {
                const meta = OFFICE_STATUS_META[ev.status];
                return (
                  <li
                    key={ev.id}
                    className="flex items-center justify-between gap-2 rounded-lg border border-[#1e2e49] bg-[#121e34]/85 px-2.5 py-1.5 text-[11px]"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectWorker(ev.workerId)}
                        className="shrink-0 font-bold text-[#60a5fa] hover:underline"
                      >
                        {ev.workerName}
                      </button>
                      <span className="truncate text-[#edf3ff]">{ev.summary}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span
                        className="rounded border px-1.5 py-px text-[9px] font-semibold"
                        style={{
                          color: meta.color,
                          backgroundColor: meta.bg,
                          borderColor: meta.border,
                        }}
                      >
                        {meta.label}
                      </span>
                      <span className="text-[10px] text-[#8898b3]">
                        {new Date(ev.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
