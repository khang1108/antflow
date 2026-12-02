import {
  type InspectorSelection
} from '@/features/fleet/components/snippetRequest';
import { Button } from '@/shared/ui/Button';
import { ArrowRight } from 'lucide-react';

interface FleetServiceDetailsProps {
  selection: InspectorSelection;
  onInspectL2: ((targetId: string) => void) | undefined;
}

export function FleetServiceDetails({
  selection,
  onInspectL2,
}: FleetServiceDetailsProps) {
  return (
    <>
      {selection.kind === 'fleet_service' && (
        <>
          <dl className="af-subcard grid grid-cols-2 gap-3 p-3.5 font-mono text-[0.76rem]">
            <div>
              <dt className="text-zinc-400">Files</dt>
              <dd className="text-zinc-100 tabular-nums">{selection.service.files}</dd>
            </div>
            <div>
              <dt className="text-zinc-400">Entrypoints</dt>
              <dd className="text-zinc-100 tabular-nums">{selection.service.entrypoints}</dd>
            </div>
            <div>
              <dt className="text-zinc-400">Sinks</dt>
              <dd className="text-zinc-100 tabular-nums">{selection.service.sinks}</dd>
            </div>
            <div>
              <dt className="text-zinc-400">External Calls</dt>
              <dd className="text-zinc-100 tabular-nums">{selection.service.externalCalls}</dd>
            </div>
          </dl>

          {onInspectL2 && (
            <Button
              variant="primary"
              className="w-full"
              onClick={() => onInspectL2(selection.service.targetId)}
            >
              Inspect Service Graph (L2)
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          )}

          <div className="space-y-2">
            <div className="font-mono text-[0.72rem] font-semibold tracking-wider text-zinc-400 uppercase">
              Connected Peer Channels ({selection.relatedLinks.length})
            </div>
            {selection.relatedLinks.length === 0 ? (
              <p className="text-zinc-400">No cross-service channels stitched for this target.</p>
            ) : (
              <ul className="space-y-1.5 font-mono text-[0.76rem]">
                {selection.relatedLinks.map((l, idx) => {
                  const fwdHeaders = l.forwardedIdentityHeaders ?? [];
                  const fwdFields = l.forwardedIdentityFields ?? [];
                  return (
                    <li
                      key={`${l.producerServiceId}-${l.consumerServiceId}-${idx}`}
                      className="af-subcard space-y-1 px-3 py-2 text-zinc-300"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span>
                          {l.producerServiceId} → {l.consumerServiceId}
                        </span>
                        {l.trustGap && (
                          <span className="rounded-full border border-rose-400/35 bg-rose-500/15 px-2 py-0.5 text-[0.68rem] font-semibold text-rose-300">
                            TRUST GAP
                          </span>
                        )}
                      </div>
                      <div className="text-[0.72rem] text-[#fb923c]">
                        {l.protocol}:{l.channelName} ({l.source})
                      </div>
                      {(fwdHeaders.length > 0 || fwdFields.length > 0) && (
                        <div className="flex flex-wrap gap-1 pt-0.5 text-[0.68rem]">
                          {fwdHeaders.map((h) => (
                            <span
                              key={`hdr-${h}`}
                              className="rounded-full border border-rose-400/25 bg-rose-400/10 px-2 py-0.5 text-rose-200"
                            >
                              {h}
                            </span>
                          ))}
                          {fwdFields.map((f) => (
                            <span
                              key={`fld-${f}`}
                              className="rounded-full border border-amber-400/25 bg-amber-400/10 px-2 py-0.5 text-amber-200"
                            >
                              {f}
                            </span>
                          ))}
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}
    </>
  );
}
