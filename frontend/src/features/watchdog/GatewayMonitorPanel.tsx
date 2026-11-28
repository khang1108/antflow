import { useEffect, useState } from 'react';
import { Activity, ArrowRight, FlaskConical } from 'lucide-react';
import type { TrafficEvent } from '@contracts/index';
import { policiesApi, type SecurityTargetSummary } from '@/shared/api/policiesApi';
import { shieldApi, type AnomalyClusterDto, type TrafficSummary } from '@/shared/api/shieldApi';
import { Button } from '@/shared/ui/Button';
import { SegmentedMeter } from '@/shared/ui/SegmentedMeter';
import { StatusPill } from '@/shared/ui/StatusPill';

const POLL_MS = 3000;
const INPUT_CLASS = 'af-capsule-select h-8';

interface GatewayMonitorPanelProps {
  onOpenIncident: (incidentId: string) => void;
}

/**
 * Shield Gateway monitoring: RPS, block rate and the 20 most recent blocked requests (paths are
 * PII-masked at write time; bodies and headers are never stored). Polls every 3s.
 */
export function GatewayMonitorPanel({ onOpenIncident }: GatewayMonitorPanelProps) {
  const [targets, setTargets] = useState<SecurityTargetSummary[]>([]);
  const [targetId, setTargetId] = useState('');
  const [traffic, setTraffic] = useState<TrafficSummary | null>(null);
  const [detections, setDetections] = useState<TrafficEvent[]>([]);
  const [anomalies, setAnomalies] = useState<AnomalyClusterDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [scenarioBusy, setScenarioBusy] = useState(false);
  const [scenarioNote, setScenarioNote] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    void policiesApi.listTargets().then((list) => {
      if (cancelled) return;
      setTargets(list);
      setTargetId((prev) => prev || list[0]?.targetId || '');
    }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!targetId) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const [summary, recent, clusters] = await Promise.all([
          shieldApi.getTraffic(targetId),
          shieldApi.getDetections(targetId, 20),
          shieldApi.getAnomalies(targetId, 10),
        ]);
        if (cancelled) return;
        setTraffic(summary);
        setDetections(recent);
        setAnomalies(clusters);
        setError(null);
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Monitoring unavailable');
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), POLL_MS);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [targetId]);

  const runScenario = async () => {
    setScenarioBusy(true);
    setScenarioNote(null);
    try {
      const started = await shieldApi.runCanaryScenario('slow-fix', targetId);
      onOpenIncident(started.incidentId);
    } catch (err) {
      setScenarioNote(err instanceof Error ? err.message : 'Scenario failed to start');
    } finally {
      setScenarioBusy(false);
    }
  };

  return (
    <section className="af-island space-y-4 p-5" data-testid="gateway-monitor">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[#26262f] pb-3">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
          <Activity className="h-3.5 w-3.5 text-emerald-400" /> Shield Gateway monitoring
        </h2>
        <div className="flex items-center gap-2">
          <select value={targetId} onChange={(e) => setTargetId(e.target.value)} className={INPUT_CLASS} aria-label="Monitored target">
            {targets.map((t) => <option key={t.id} value={t.targetId}>{t.targetId}</option>)}
          </select>
          <Button variant="secondary" disabled={!targetId || scenarioBusy} onClick={() => void runScenario()} title="Demo only (ANTFLOW_DEMO=1)">
            <FlaskConical className="h-3.5 w-3.5" /> Run slow-fix canary (demo)
          </Button>
        </div>
      </div>

      {error && <p className="text-[0.75rem] text-rose-400">{error}</p>}
      {scenarioNote && <p className="text-[0.75rem] text-amber-300">{scenarioNote}</p>}

      {traffic && (
        <div className="space-y-3">
          <div className="af-subcard overflow-hidden">
            <dl className="grid grid-cols-2 divide-y divide-dashed divide-[#26262f] text-xs md:grid-cols-5 md:divide-x md:divide-y-0">
              <div className="p-3.5"><dt className="text-zinc-500">Requests / s (60s)</dt><dd className="mt-1 font-mono text-base font-semibold text-zinc-100 tabular-nums" data-testid="monitor-rps">{traffic.rps}</dd></div>
              <div className="p-3.5"><dt className="text-zinc-500">Blocked</dt><dd className="mt-1 font-mono text-base font-semibold text-zinc-100 tabular-nums">{traffic.blockedPct === null ? '—' : `${traffic.blockedPct}%`}</dd></div>
              <div className="p-3.5"><dt className="text-zinc-500">Attacker passed</dt><dd className="mt-1 font-mono text-base font-semibold text-rose-300 tabular-nums">{traffic.attacker.succeeded}/{traffic.attacker.requests}</dd></div>
              <div className="p-3.5"><dt className="text-zinc-500">Legit blocked</dt><dd className="mt-1 font-mono text-base font-semibold text-zinc-100 tabular-nums">{traffic.legit.blocked}/{traffic.legit.requests}</dd></div>
              <div className="p-3.5">
                <dt className="text-zinc-500">Route</dt>
                <dd className="mt-1 font-mono text-xs text-zinc-200">
                  {!traffic.route.serving ? 'not serving' : traffic.route.canaryActive ? `canary ${traffic.route.candidateWeightPct}%` : 'stable only'}
                  {traffic.activeRuleIds.length > 0 && ` · ${traffic.activeRuleIds.length} block rule(s)`}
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
                    ? Math.round(((traffic.legit.requests - traffic.legit.blocked) / traffic.legit.requests) * 100)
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
      )}

      <div>
        <div className="mb-1.5 text-[0.75rem] font-medium text-zinc-400">Recent detections ({detections.length})</div>
        {detections.length === 0 ? (
          <p className="text-[0.75rem] text-zinc-500">No blocked requests yet.</p>
        ) : (
          <div className="af-subcard max-h-56 divide-y divide-dashed divide-[#26262f] overflow-auto px-3.5 py-2 font-mono text-[0.75rem] text-zinc-400">
            {detections.map((d) => (
              <div key={d.id} className="flex gap-3 py-1.5">
                <span className="text-zinc-600">{new Date(d.occurredAt).toLocaleTimeString()}</span>
                <span className="text-zinc-200">{d.method} {d.path}</span>
                <span>{d.status}</span>
                <span className="text-amber-300">{d.blockedByRuleId}</span>
                {d.demoActor && <span className="text-zinc-500">{d.demoActor}</span>}
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="border-t border-dashed border-[#26262f] pt-3" data-testid="anomaly-clusters">
        <div className="mb-1.5 text-[0.75rem] font-medium text-zinc-400">
          Flow C Anomaly Clusters ({anomalies.length})
        </div>
        {anomalies.length === 0 ? (
          <p className="text-[0.75rem] text-zinc-500">No runtime anomaly clusters detected yet.</p>
        ) : (
          <div className="divide-y divide-dashed divide-[#26262f] text-xs">
            {anomalies.map((cluster) => (
              <div key={cluster.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-medium text-zinc-200">{cluster.kind}</span>
                    <span className="font-mono text-[0.75rem] text-zinc-400">{cluster.path}</span>
                    <StatusPill status={cluster.triageLabel ?? cluster.status} subtle />
                  </div>
                  <div className="font-mono text-[0.6875rem] text-zinc-500 tabular-nums">
                    {cluster.eventCount} events · last seen {new Date(cluster.lastSeenAt).toLocaleTimeString()}
                  </div>
                </div>
                {cluster.incidentId && (
                  <Button
                    variant="secondary"
                    size="xs"
                    onClick={() => onOpenIncident(cluster.incidentId!)}
                  >
                    Open <ArrowRight className="h-3 w-3" />
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
