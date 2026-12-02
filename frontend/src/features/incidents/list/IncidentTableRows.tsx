import { cn } from '@/shared/lib/cn';
import { StatusPill } from '@/shared/ui/StatusPill';
import type { IncidentSource, IncidentSummary } from "@contracts/index";
import type { LucideIcon } from 'lucide-react';
import {
  ArrowUpRight
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface IncidentTableRowsProps {
  pagedIncidents: IncidentSummary[];
  sourceIconMeta: (source: IncidentSource) => { label: string; badgeClass: string; Icon: LucideIcon; };
  previewIncident: IncidentSummary | null;
  setPreviewId: Dispatch<SetStateAction<string | null>>;
  handleOpenIncident: (id: string) => void;
  rowSelectedBorder: (incident: IncidentSummary) => string;
  severityTextClass: (severity: string | null | undefined) => string;
}

export function IncidentTableRows({
  pagedIncidents,
  sourceIconMeta,
  previewIncident,
  setPreviewId,
  handleOpenIncident,
  rowSelectedBorder,
  severityTextClass,
}: IncidentTableRowsProps) {
  return (
    <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)] py-1">
      {pagedIncidents.map((incident) => {
        const meta = sourceIconMeta(incident.source);
        const SourceIcon = meta.Icon;
        const isPreviewed = previewIncident?.id === incident.id;

        return (
          <div key={incident.id} className="py-1">
            <button
              type="button"
              onMouseEnter={() => setPreviewId(incident.id)}
              onFocus={() => setPreviewId(incident.id)}
              onClick={() => handleOpenIncident(incident.id)}
              className={cn(
                'grid w-full grid-cols-1 items-center gap-2 rounded-2xl border px-3 py-2.5 text-left text-xs transition-colors md:grid-cols-[minmax(0,1fr)_76px_136px_84px_20px] md:gap-3',
                isPreviewed
                  ? rowSelectedBorder(incident)
                  : 'border-transparent hover:border-[#2a2a34] hover:bg-[#191921]',
              )}
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  className={cn(
                    'grid h-8 w-8 shrink-0 place-items-center rounded-full border',
                    meta.badgeClass,
                  )}
                >
                  <SourceIcon className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <div className="truncate font-medium text-zinc-100">
                    {incident.title}
                  </div>
                  <div className="mt-0.5 flex min-w-0 items-center gap-1.5 font-mono text-[0.72rem] text-zinc-400">
                    <span className="truncate text-zinc-300">{incident.targetId}</span>
                    <span className="shrink-0 rounded-full border border-[var(--border-input)] bg-[#18181f] px-1.5 py-0.2 text-[0.65rem] uppercase text-zinc-300">
                      {incident.source}
                    </span>
                    <span className="truncate text-zinc-500">{incident.id}</span>
                  </div>
                </div>
              </div>

              <div
                className={`text-[0.74rem] uppercase ${severityTextClass(incident.severity)}`}
              >
                {incident.severity ?? '—'}
              </div>

              <div>
                <StatusPill status={incident.status} />
              </div>

              <div className="text-left text-[0.72rem] text-zinc-400 tabular-nums md:text-right">
                {new Date(incident.updatedAt).toLocaleDateString()}
              </div>

              <div className="hidden justify-end md:flex">
                <ArrowUpRight className="h-3.5 w-3.5 text-zinc-400" />
              </div>
            </button>
          </div>
        );
      })}
    </div>
  );
}
