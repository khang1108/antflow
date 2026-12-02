import {
  type FleetKnowledgeGraph
} from '@/shared/api/fleetGraphApi';
import {
  AlertTriangle
} from 'lucide-react';

interface FleetTrustGapsProps {
  fleet: FleetKnowledgeGraph;
}

export function FleetTrustGaps({
  fleet,
}: FleetTrustGapsProps) {
  return (
    <section
      data-testid="fleet-trust-gaps-panel"
      className="af-island border-rose-500/30 p-5"
    >
      <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
        <AlertTriangle className="h-3.5 w-3.5 text-rose-400" />
        Cross-Service Trust Boundary Gaps (APIGraph L1) ({fleet.trustGaps!.length})
      </h2>
      <ul className="space-y-2.5 font-mono text-xs">
        {fleet.trustGaps!.map((gap, idx) => {
          const channelDisplay = gap.channelName ?? gap.consumerRoute ?? '';
          const headers = gap.forwardedIdentityHeaders ?? [];
          const fields = gap.forwardedIdentityFields ?? [];
          return (
            <li
              key={`${gap.producerServiceId}-${gap.consumerServiceId}-${channelDisplay}-${idx}`}
              className="af-subcard space-y-1.5 border-rose-500/20 px-3.5 py-3 text-zinc-200"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-zinc-100">
                  {gap.producerServiceId} → {gap.consumerServiceId}
                </span>
                <span className="rounded-full border border-rose-400/30 bg-rose-500/10 px-2.5 py-0.5 text-[0.7rem] font-semibold text-rose-300">
                  {gap.protocol.toUpperCase()} {channelDisplay}
                </span>
              </div>
              <p className="font-sans text-xs text-zinc-300">{gap.reason}</p>
              {(headers.length > 0 || fields.length > 0) && (
                <div className="flex flex-wrap gap-1.5 pt-0.5 text-[0.7rem]">
                  {headers.map((h) => (
                    <span
                      key={`hdr-${h}`}
                      className="rounded-full border border-rose-400/25 bg-rose-400/10 px-2 py-0.5 text-rose-200"
                    >
                      header: {h}
                    </span>
                  ))}
                  {fields.map((f) => (
                    <span
                      key={`fld-${f}`}
                      className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-0.5 text-amber-200"
                    >
                      field: {f}
                    </span>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
