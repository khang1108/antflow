import { useEffect, useState } from 'react';
import { AlertTriangle, FlaskConical, ShieldAlert } from 'lucide-react';
import type { TrafficEvent } from '@contracts/index';
import { shieldApi } from '@/shared/api/shieldApi';
import type { TelemetryDashboardResponse, TelemetryWindow } from '@/shared/api/telemetryApi';
import type { AppRoute } from '@/store/useWorkforceStore';
import { StatusPill } from '@/shared/ui/StatusPill';
import { GatewayTrafficChart } from './GatewayTrafficChart';
import { formatDurationMs, formatRelativeTime } from './telemetryFormatters';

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
  const [detectionsError, setDetectionsError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(Date.now);

  useEffect(() => {
    let cancelled = false;
    const loadDetections = async () => {
      try {
        const list = await shieldApi.getDetections(selectedTargetId || undefined, 20);
        if (cancelled) return;
        setDetections(list);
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
      <section className="rounded-2xl border border-white/[0.07] bg-gradient-to-b from-[#161826] via-[#131521] to-[#10111a] shadow-[0_12px_32px_-16px_rgba(0,0,0,0.7)]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.06] px-5 py-4">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-white">
              <FlaskConical className="h-4 w-4 text-sky-400" />
              Staging Canary Rollouts &amp; M6 Rollback Latency
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Pre-merge canary runs comparing candidate patches against stable traffic on 127.0.0.1
            </p>
          </div>
          {m6 && (
            <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400 tabular-nums">
              <span>
                Median rollback:{' '}
                <strong className="font-mono text-white">
                  {formatDurationMs(m6.medianRollbackLatencyMs)}
                </strong>
              </span>
              <span className="text-emerald-400">{m6.passedCount} passed</span>
              <span className={m6.rolledBackCount > 0 ? 'text-rose-400' : 'text-slate-400'}>
                {m6.rolledBackCount} rolled back
              </span>
              {m6.activeCount > 0 && <span className="text-sky-400">{m6.activeCount} active</span>}
            </div>
          )}
        </div>

        {rollouts.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-slate-400">
            No staging canary rollouts recorded in this window.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-white/[0.06] text-[0.72rem] text-slate-400">
                  <th className="px-5 py-3 font-medium">Target / Finding</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Weight</th>
                  <th className="px-4 py-3 font-medium">M6 Rollback</th>
                  <th className="px-4 py-3 font-medium">Notes</th>
                  <th className="px-5 py-3 text-right font-medium">Started</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05]">
                {rollouts.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => onOpenIncident(r.incidentId)}
                    className="cursor-pointer transition-colors hover:bg-white/[0.025]"
                  >
                    <td className="px-5 py-3">
                      <div className="font-mono text-slate-200">{r.targetId}</div>
                      <div className="font-mono text-[0.72rem] text-slate-400">{r.findingId}</div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill status={r.status} subtle />
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-300 tabular-nums">
                      {r.currentWeightPct !== null ? `${r.currentWeightPct}%` : '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-300 tabular-nums">
                      {formatDurationMs(r.rollbackLatencyMs)}
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 text-slate-400">
                      {r.rollbackReason ?? 'Healthy'}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-[0.72rem] text-slate-400 tabular-nums">
                      {formatRelativeTime(r.startedAt, nowMs)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Bottom 2-col: Open Anomaly Clusters + Recent Blocked Detections */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <section className="flex flex-col rounded-2xl border border-white/[0.07] bg-gradient-to-b from-[#161826] via-[#131521] to-[#10111a] shadow-[0_12px_32px_-16px_rgba(0,0,0,0.7)]">
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-4">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-white">
                <AlertTriangle className="h-4 w-4 text-amber-400" />
                Open Anomaly Clusters
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Grouped 5xx spikes, latency shifts, and suspicious probe patterns
              </p>
            </div>
            <span className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-xs text-slate-300 tabular-nums">
              {clusters.length}
            </span>
          </div>

          <div className="flex-1 divide-y divide-white/[0.05]">
            {clusters.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-slate-400">
                No open anomaly clusters detected.
              </div>
            ) : (
              clusters.map((cluster) => (
                <div
                  key={cluster.id}
                  className="flex items-center justify-between gap-3 px-5 py-3.5"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-medium text-amber-300">{cluster.kind}</span>
                      <span className="font-mono text-slate-300">{cluster.targetId}</span>
                      {cluster.triageLabel && (
                        <span className="rounded-md bg-white/[0.06] px-1.5 py-0.5 text-[0.68rem] text-slate-300">
                          {cluster.triageLabel}
                        </span>
                      )}
                    </div>
                    <div className="truncate font-mono text-[0.72rem] text-slate-400">
                      {cluster.path}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    <div className="text-right tabular-nums">
                      <div className="font-mono text-xs font-semibold text-white">
                        {cluster.eventCount}
                      </div>
                      <div className="text-[0.68rem] text-slate-400">
                        {formatRelativeTime(cluster.lastSeenAt, nowMs)}
                      </div>
                    </div>
                    {cluster.incidentId && (
                      <button
                        type="button"
                        onClick={() => onOpenIncident(cluster.incidentId!)}
                        className="rounded-lg border border-white/10 bg-[#1a1c29] px-2.5 py-1 text-xs text-slate-200 transition-colors hover:border-white/20 hover:text-white"
                      >
                        Inspect
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </section>

        <section className="flex flex-col rounded-2xl border border-white/[0.07] bg-gradient-to-b from-[#161826] via-[#131521] to-[#10111a] shadow-[0_12px_32px_-16px_rgba(0,0,0,0.7)]">
          <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-4">
            <div>
              <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-white">
                <ShieldAlert className="h-4 w-4 text-rose-400" />
                Recent Blocked Detections
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                PII-masked paths intercepted by active Shield Gateway block rules
              </p>
            </div>
            <span className="rounded-md bg-white/[0.06] px-2 py-0.5 font-mono text-xs text-slate-300 tabular-nums">
              {detections.length}
            </span>
          </div>

          <div className="max-h-72 flex-1 divide-y divide-white/[0.05] overflow-y-auto">
            {detectionsError ? (
              <div className="px-5 py-6 text-xs text-rose-400">{detectionsError}</div>
            ) : detections.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-slate-400">
                No blocked requests recorded yet.
              </div>
            ) : (
              detections.map((d) => (
                <div
                  key={d.id}
                  className="flex items-center justify-between gap-3 px-5 py-3 font-mono text-xs"
                >
                  <div className="min-w-0">
                    <div className="truncate text-slate-200">
                      <span className="text-slate-400">{d.method}</span> {d.path}
                    </div>
                    <div className="truncate text-[0.68rem] text-slate-400">
                      {d.blockedByRuleId ?? 'gateway-rule'}
                      {d.demoActor ? ` · ${d.demoActor}` : ''}
                    </div>
                  </div>
                  <div className="shrink-0 text-right tabular-nums">
                    <div className="text-amber-300">{d.status}</div>
                    <div className="text-[0.68rem] text-slate-400">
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
