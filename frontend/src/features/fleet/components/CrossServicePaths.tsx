import {
  type FleetKnowledgeGraph
} from '@/shared/api/fleetGraphApi';
import {
  Network,
  ShieldAlert
} from 'lucide-react';

interface CrossServicePathsProps {
  fleet: FleetKnowledgeGraph;
}

export function CrossServicePaths({
  fleet,
}: CrossServicePathsProps) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="af-island p-5">
        <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
          <Network className="h-3.5 w-3.5 text-zinc-400" />
          Cross-Service Links ({fleet.crossServiceLinks.length})
        </h2>
        {fleet.crossServiceLinks.length === 0 ? (
          <p className="text-xs text-zinc-400">No cross-service links detected yet.</p>
        ) : (
          <ul className="max-h-72 space-y-2 overflow-y-auto pr-1 font-mono text-xs">
            {fleet.crossServiceLinks.map((link, idx) => (
              <li
                key={`${link.producerServiceId}-${link.consumerServiceId}-${idx}`}
                className="af-subcard flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-zinc-300"
              >
                <span>
                  {link.producerServiceId} → {link.consumerServiceId}
                </span>
                <span className="rounded-full border border-[#fb923c]/25 bg-[#fb923c]/10 px-2.5 py-0.5 text-[0.7rem] text-[#fb923c]">
                  {link.protocol}:{link.channelName}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="af-island p-5">
        <h2 className="mb-3 flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
          <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
          Cross-Service Attack Paths ({fleet.crossServiceAttackPaths.length})
        </h2>
        {fleet.crossServiceAttackPaths.length === 0 ? (
          <p className="text-xs text-zinc-400">No cross-service attack paths detected.</p>
        ) : (
          <ul className="max-h-72 space-y-2 overflow-y-auto pr-1 font-mono text-xs">
            {fleet.crossServiceAttackPaths.map((p, idx) => (
              <li
                key={`${p.producerServiceId}-${p.consumerServiceId}-${idx}`}
                className="af-subcard px-3.5 py-2.5 text-zinc-300"
              >
                <div>
                  [{p.producerServiceId}] {p.producerEntry} → [{p.consumerServiceId}]{' '}
                  {p.consumerSink}
                </div>
                <div className="mt-1 text-[0.76rem] text-zinc-400">
                  {p.protocol}:{p.channelName} ·{' '}
                  <span className={p.consumerGuarded ? 'text-emerald-400' : 'text-rose-400'}>
                    {p.consumerGuarded ? 'consumer guarded' : 'consumer unguarded'}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
