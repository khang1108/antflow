import type { ImportAdvisoryResponse } from '@/shared/api/incidentsApi';
import { Button } from '@/shared/ui/Button';
import { StatusPill } from '@/shared/ui/StatusPill';
import {
  ArrowRight,
  CheckCircle2,
  FileWarning
} from 'lucide-react';

interface AdvisoryLookupResultProps {
  result: ImportAdvisoryResponse;
  openIncident: (incidentId: string) => void;
}

export function AdvisoryLookupResult({
  result,
  openIncident,
}: AdvisoryLookupResultProps) {
  return (
    <section className="af-island space-y-3 p-5" data-testid="advisory-lookup-result">
      <div className="flex items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
        <h2 className="truncate text-xs font-semibold text-zinc-100">
          {result.advisory.advisoryId} · {result.advisory.packageName}
        </h2>
        <span className="rounded-full border border-rose-400/25 bg-rose-400/10 px-2.5 py-0.5 font-mono text-[0.72rem] font-medium text-rose-300">
          {result.advisory.severity}
        </span>
      </div>

      <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)]">
        {result.results.map((item) => (
          <div
            key={item.targetId}
            className="flex items-center justify-between gap-3 py-2.5 text-xs"
          >
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2">
                {item.outcome === 'not_affected' ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                ) : (
                  <FileWarning className="h-3.5 w-3.5 shrink-0 text-amber-400" />
                )}
                <span className="font-mono font-medium text-zinc-100">{item.targetId}</span>
                <StatusPill status={item.outcome} subtle />
              </div>
              {'reason' in item && (
                <div className="pl-5 text-[0.75rem] text-zinc-400">{item.reason}</div>
              )}
              {(item.outcome === 'campaign_started' || item.outcome === 'campaign_running') && (
                <div className="pl-5 text-[0.75rem] text-zinc-500">
                  Advisory chain running (reachable? triggerable? exploitable?). The result lands in the VEX panel; an incident opens only if the Arbiter confirms an exploit.
                </div>
              )}
            </div>

            {item.outcome === 'already_open' && (
              <Button
                variant="secondary"
                size="xs"
                onClick={() => openIncident(item.incidentId)}
              >
                Open <ArrowRight className="h-3 w-3" />
              </Button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
