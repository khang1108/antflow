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
      <section className="af-island af-island-hover">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-dashed border-[var(--border-subtle-strong)] px-5 py-4">
          <div>
            <h2 className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-zinc-100">
              <FlaskConical className="h-4 w-4 text-zinc-300" />
              Staging Canary Rollouts &amp; M6 Rollback Latency
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Pre-merge canary runs comparing candidate patches against stable traffic on 127.0.0.1
            </p>
          </div>
          {m6 && (
            <div className="flex flex-wrap items-center gap-3 text-xs text-zinc-400 tabular-nums">
              <span>
                Median rollback:{' '}
                <strong className="font-mono text-zinc-100">
                  {formatDurationMs(m6.medianRollbackLatencyMs)}
                </strong>
              </span>
              <span className="text-emerald-400">{m6.passedCount} passed</span>
              <span className={m6.rolledBackCount > 0 ? 'text-rose-400' : 'text-zinc-400'}>
                {m6.rolledBackCount} rolled back
              </span>
              {m6.activeCount > 0 && <span className="text-zinc-200">{m6.activeCount} active</span>}
            </div>
          )}
        </div>

        {rollouts.length === 0 ? (
          <div className="px-5 py-8 text-center text-xs text-zinc-400">
            No staging canary rollouts recorded in this window.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[620px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-dashed border-[var(--border-subtle-strong)] text-[0.72rem] text-zinc-400">
                  <th className="px-5 py-3 font-medium">Target / Finding</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Weight</th>
                  <th className="px-4 py-3 font-medium">M6 Rollback</th>
                  <th className="px-4 py-3 font-medium">Notes</th>
                  <th className="px-5 py-3 text-right font-medium">Started</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-dashed divide-[var(--border-subtle-strong)]">
                {rollouts.map((r) => (
                  <tr
                    key={r.id}
                    onClick={() => onOpenIncident(r.incidentId)}
                    className="cursor-pointer transition-colors hover:bg-[#191922]"
                  >
                    <td className="px-5 py-3">
                      <div className="font-mono text-zinc-200">{r.targetId}</div>
                      <div className="font-mono text-[0.72rem] text-zinc-400">{r.findingId}</div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusPill status={r.status} subtle />
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-300 tabular-nums">
                      {r.currentWeightPct !== null ? `${r.currentWeightPct}%` : '—'}
                    </td>
                    <td className="px-4 py-3 font-mono text-zinc-300 tabular-nums">
                      {formatDurationMs(r.rollbackLatencyMs)}
                    </td>
                    <td className="max-w-xs truncate px-4 py-3 text-zinc-400">
                      {r.rollbackReason ?? 'Healthy'}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-[0.72rem] text-zinc-400 tabular-nums">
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
