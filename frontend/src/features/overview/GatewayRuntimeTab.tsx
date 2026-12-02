import { shieldApi } from '@/shared/api/shieldApi';
import type { TelemetryDashboardResponse, TelemetryWindow } from '@/shared/api/telemetryApi';
import type { AppRoute } from '@/store/useAppStore';
import type { TrafficEvent } from '@contracts/index';
import { ShieldAlert } from 'lucide-react';
import { useEffect, useState } from 'react';
import { AnomalyClusters } from './components/AnomalyClusters';
import { CanaryRollouts } from './components/CanaryRollouts';
import { GatewayTrafficChart } from './GatewayTrafficChart';
import { formatRelativeTime } from './telemetryFormatters';

interface GatewayRuntimeTabProps {
  dashboard: TelemetryDashboardResponse | null;
  windowDuration: TelemetryWindow;
  selectedTargetId: string;
  onWindowChange: (window: TelemetryWindow) => void;
  onNavigate: (route: AppRoute) => void;
  onOpenIncident: (incidentId: string) => void;
}

export function GatewayRuntimeTab({
  dashboard,
  windowDuration,
  selectedTargetId,
  onWindowChange,
  onNavigate,
  onOpenIncident,
}: GatewayRuntimeTabProps) {
  const [detections, setDetections] = useState<TrafficEvent[]>([]);
  const [evidenceByClusterId, setEvidenceByClusterId] = useState<
    Record<string, Record<string, unknown>>
  >({});
  const [detectionsError, setDetectionsError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(Date.now);

  useEffect(() => {
    let cancelled = false;
    const loadDetections = async () => {
      try {
        const [list, anomalyList] = await Promise.all([
          shieldApi.getDetections(selectedTargetId || undefined, 20),
          shieldApi.getAnomalies(selectedTargetId || undefined, 20).catch(() => []),
        ]);
        if (cancelled) return;
        setDetections(list);
        const nextEvidence: Record<string, Record<string, unknown>> = {};
        for (const item of anomalyList) {
          nextEvidence[item.id] = item.evidence;
        }
        setEvidenceByClusterId(nextEvidence);
        setDetectionsError(null);
        setNowMs(Date.now());
      } catch (err) {
        if (cancelled) return;
        setDetectionsError(err instanceof Error ? err.message : 'Unable to load recent detections');
      }
    };
    void loadDetections();
    const timer = window.setInterval(() => void loadDetections(), 5000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selectedTargetId]);

  const m6 = dashboard?.kpis.m6Rollout;
  const rollouts = dashboard?.activeDefenses.recentRollouts ?? [];
  const clusters = dashboard?.activeDefenses.openAnomalyClusters ?? [];

  return (
    <div className="space-y-4">
      <GatewayTrafficChart
        buckets={dashboard?.trafficSeries.buckets ?? []}
        markers={dashboard?.trafficSeries.markers ?? []}
        window={windowDuration}
        onWindowChange={onWindowChange}
        onNavigate={onNavigate}
        onOpenIncident={onOpenIncident}
      />

      {/* Staging Canary Rollouts & M6 Rollback Latency */}
      <CanaryRollouts m6={m6} rollouts={rollouts} onOpenIncident={onOpenIncident} nowMs={nowMs} />

      {/* Bottom 2-col: Open Anomaly Clusters + Recent Blocked Detections */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <AnomalyClusters clusters={clusters} evidenceByClusterId={evidenceByClusterId} onOpenIncident={onOpenIncident} nowMs={nowMs} />

        <section className="af-island af-island-hover flex flex-col">
          <div className="flex items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] px-5 py-4">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-zinc-100">
                <ShieldAlert className="h-4 w-4 text-rose-400" />
                Recent Blocked Detections
              </h2>
              <p className="mt-0.5 text-xs text-zinc-400">
                PII-masked paths intercepted by active Shield Gateway block rules
              </p>
            </div>
            <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-xs text-zinc-300 tabular-nums">
              {detections.length}
            </span>
          </div>

          <div className="max-h-72 flex-1 divide-y divide-dashed divide-[var(--border-subtle-strong)] overflow-y-auto">
            {detectionsError ? (
              <div className="px-5 py-6 text-xs text-rose-400">{detectionsError}</div>
            ) : detections.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-zinc-400">
                No blocked requests recorded yet.
              </div>
            ) : (
              detections.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between gap-3 px-5 py-3 font-mono text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate text-zinc-200">
                      <span className="text-zinc-400">{d.method}</span> {d.path}
                    </div>
                    <div className="truncate text-[0.74rem] text-zinc-400">
                      {d.blockedByRuleId ?? 'gateway-rule'}
                      {d.demoActor ? ` · ${d.demoActor}` : ''}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="text-amber-400">{d.status}</div>
                    <div className="text-[0.74rem] text-zinc-400">
                      {formatRelativeTime(d.occurredAt, nowMs)}
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
