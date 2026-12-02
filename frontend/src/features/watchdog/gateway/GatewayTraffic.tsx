import type { TrafficSummary } from '@/shared/api/shieldApi';
import { SegmentedMeter } from '@/shared/ui/SegmentedMeter';

interface GatewayTrafficProps {
  traffic: TrafficSummary;
}

export function GatewayTraffic({
  traffic,
}: GatewayTrafficProps) {
  return (
    <div className="space-y-3">
      <div className="af-subcard overflow-hidden">
        <dl className="grid grid-cols-2 divide-y divide-dashed divide-[var(--border-subtle-strong)] text-xs md:grid-cols-5 md:divide-x md:divide-y-0">
          <div className="p-3.5">
            <dt className="text-zinc-400">Requests / s (60s)</dt>
            <dd
              className="mt-1 font-mono text-base font-semibold text-zinc-100 tabular-nums"
              data-testid="monitor-rps"
            >
              {traffic.rps}
            </dd>
          </div>
          <div className="p-3.5">
            <dt className="text-zinc-400">Blocked</dt>
            <dd className="mt-1 font-mono text-base font-semibold text-zinc-100 tabular-nums">
              {traffic.blockedPct === null ? '—' : `${traffic.blockedPct}%`}
            </dd>
          </div>
          <div className="p-3.5">
            <dt className="text-zinc-400">Attacker passed</dt>
            <dd className="mt-1 font-mono text-base font-semibold text-rose-300 tabular-nums">
              {traffic.attacker.succeeded}/{traffic.attacker.requests}
            </dd>
          </div>
          <div className="p-3.5">
            <dt className="text-zinc-400">Legit blocked</dt>
            <dd className="mt-1 font-mono text-base font-semibold text-zinc-100 tabular-nums">
              {traffic.legit.blocked}/{traffic.legit.requests}
            </dd>
          </div>
          <div className="p-3.5">
            <dt className="text-zinc-400">Route</dt>
            <dd className="mt-1 font-mono text-xs text-zinc-200">
              {!traffic.route.serving
                ? 'not serving'
                : traffic.route.canaryActive
                  ? `canary ${traffic.route.candidateWeightPct}%`
                  : 'stable only'}
              {traffic.activeRuleIds.length > 0 &&
                ` · ${traffic.activeRuleIds.length} block rule(s)`}
            </dd>
          </div>
        </dl>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="af-subcard p-3.5">
          <SegmentedMeter
            value={traffic.blockedPct ?? 0}
            segments={20}
            tone={(traffic.blockedPct ?? 0) >= 95 ? 'emerald' : 'amber'}
            compact
            label="Attack Interception"
            valueLabel={traffic.blockedPct === null ? '—' : `${traffic.blockedPct}%`}
          />
        </div>
        <div className="af-subcard p-3.5">
          <SegmentedMeter
            value={
              traffic.legit.requests > 0
                ? Math.round(
                  ((traffic.legit.requests - traffic.legit.blocked) /
                    traffic.legit.requests) *
                  100,
                )
                : 100
            }
            segments={20}
            tone={traffic.legit.blocked === 0 ? 'emerald' : 'rose'}
            compact
            label="Legit Pass-Through"
            valueLabel={
              traffic.legit.requests > 0
                ? `${(((traffic.legit.requests - traffic.legit.blocked) / traffic.legit.requests) * 100).toFixed(1)}%`
                : '100%'
            }
          />
        </div>
      </div>
    </div>
  );
}
