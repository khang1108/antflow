import type { TelemetryDashboardResponse } from '@/shared/api/telemetryApi';
import { StatusPill } from '@/shared/ui/StatusPill';
import { AlertTriangle } from 'lucide-react';
import { formatRelativeTime } from '../telemetryFormatters';

function extractEvidencePills(evidence: Record<string, unknown> | undefined): string[] {
  if (!evidence) return [];
  const pills: string[] = [];
  if (typeof evidence.raceBurstCount === 'number' && evidence.raceBurstCount > 0) {
    pills.push(`burst ×${evidence.raceBurstCount}`);
  }
  if (typeof evidence.distinctTargets === 'number' && evidence.distinctTargets > 0) {
    pills.push(`${evidence.distinctTargets} targets`);
  }
  if (Array.isArray(evidence.driftFields) && evidence.driftFields.length > 0) {
    const fields = evidence.driftFields.filter((f): f is string => typeof f === 'string');
    if (fields.length > 0) {
      pills.push(`drift: ${fields.slice(0, 3).join(', ')}${fields.length > 3 ? '…' : ''}`);
    }
  }
  if (evidence.unprotectedWriteInGraph === true) {
    pills.push('unprotected write');
  }
  return pills;
}

export function AnomalyClusters({
  clusters,
  evidenceByClusterId,
  onOpenIncident,
  nowMs,
}: {
  clusters: TelemetryDashboardResponse['activeDefenses']['openAnomalyClusters'];
  evidenceByClusterId: Record<string, Record<string, unknown>>;
  onOpenIncident: (id: string) => void;
  nowMs: number;
}) {
  return (
    <section className="af-island af-island-hover flex flex-col">
      <div className="flex items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] px-5 py-4">
        <div>
          <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-zinc-100">
            <AlertTriangle className="h-4 w-4 text-amber-400" />
            Open Anomaly Clusters
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Grouped 5xx spikes, latency shifts, 2xx behavioral drift, and suspicious probe patterns
          </p>
        </div>
        <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-xs text-zinc-300 tabular-nums">
          {clusters.length}
        </span>
      </div>

      <div className="flex-1 divide-y divide-dashed divide-[var(--border-subtle-strong)]">
        {clusters.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-zinc-400">
            No open anomaly clusters detected.
          </div>
        ) : (
          clusters.map((cluster) => {
            const evidencePills = extractEvidencePills(
              cluster.evidence ?? evidenceByClusterId[cluster.id],
            );
            return (
              <div
                key={cluster.id}
                className="flex items-center justify-between gap-3 px-5 py-3.5"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <StatusPill status={cluster.kind} subtle />
                    <span className="font-mono text-zinc-300">{cluster.targetId}</span>
                    {cluster.triageLabel && (
                      <StatusPill status={cluster.triageLabel} subtle />
                    )}
                  </div>
                  <div className="truncate font-mono text-[0.72rem] text-zinc-400">
                    {cluster.path}
                  </div>
                  {evidencePills.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 font-mono text-[0.68rem]">
                      {evidencePills.map((pill) => (
                        <span
                          key={pill}
                          className="rounded-full border border-[#2c2c35] bg-[#18181f] px-2 py-0.5 text-zinc-300"
                        >
                          {pill}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <div className="text-right tabular-nums">
                    <div className="font-mono text-xs font-semibold text-zinc-100">
                      {cluster.eventCount}
                    </div>
                    <div className="text-[0.74rem] text-zinc-400">
                      {formatRelativeTime(cluster.lastSeenAt, nowMs)}
                    </div>
                  </div>
                  {cluster.incidentId && (
                    <button
                      type="button"
                      onClick={() => onOpenIncident(cluster.incidentId!)}
                      className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-3 py-1 text-xs text-zinc-200 transition-colors hover:border-zinc-600 hover:bg-[#22222b] hover:text-zinc-50"
                    >
                      Inspect
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
