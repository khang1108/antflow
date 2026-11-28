import { useCallback, useEffect, useState } from 'react';
import { Activity, ArrowRight, FlaskConical, RefreshCw } from 'lucide-react';
import type { TrafficEvent } from '@contracts/index';
import { TARGETS_UPDATED_EVENT } from '@/features/repositories/repositories.utils';
import { policiesApi, type SecurityTargetSummary } from '@/shared/api/policiesApi';
import {
  extractAnomalyTriageRationale,
  shieldApi,
  type AnomalyClusterDto,
  type TrafficSummary,
} from '@/shared/api/shieldApi';
import { Button } from '@/shared/ui/Button';
import { SegmentedMeter } from '@/shared/ui/SegmentedMeter';
import { StatusPill } from '@/shared/ui/StatusPill';
import { useWorkforceStore } from '@/store/useWorkforceStore';

const POLL_MS = 3000;
const INPUT_CLASS = 'af-capsule-select h-8';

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

export interface GatewayMonitorPanelProps {
  onOpenIncident: (incidentId: string) => void;
  demoEnabled?: boolean;
  initialTargetId?: string;
  initialTargets?: SecurityTargetSummary[];
  initialTraffic?: TrafficSummary | null;
  initialDetections?: TrafficEvent[];
  initialAnomalies?: AnomalyClusterDto[];
}

/**
 * Shield Gateway monitoring: RPS, block rate, recent blocked requests (PII-masked at write time)
 * and Flow C runtime anomaly clusters with AI triage rationale and manual re-triage.
 */
export function GatewayMonitorPanel({
  onOpenIncident,
  demoEnabled = false,
  initialTargetId = '',
  initialTargets = [],
  initialTraffic = null,
  initialDetections = [],
  initialAnomalies = [],
}: GatewayMonitorPanelProps) {
  const isOrgAdmin = useWorkforceStore((s) =>
    (s.authSession?.principal.roles ?? []).includes('org_admin'),
  );
  const showToast = useWorkforceStore((s) => s.showToast);

  const [targets, setTargets] = useState<SecurityTargetSummary[]>(initialTargets);
  const [targetId, setTargetId] = useState(
    initialTargetId || initialTargets[0]?.targetId || '',
  );
  const [traffic, setTraffic] = useState<TrafficSummary | null>(initialTraffic);
  const [detections, setDetections] = useState<TrafficEvent[]>(initialDetections);
  const [anomalies, setAnomalies] = useState<AnomalyClusterDto[]>(initialAnomalies);
  const [error, setError] = useState<string | null>(null);
  const [scenarioBusy, setScenarioBusy] = useState(false);
  const [scenarioNote, setScenarioNote] = useState<string | null>(null);
  const [retriageBusyId, setRetriageBusyId] = useState<string | null>(null);

  const refreshTargets = useCallback(() => {
    return policiesApi
      .listTargets()
      .then((list) => {
        setTargets(list);
        setTargetId((prev) =>
          prev && list.some((t) => t.targetId === prev) ? prev : list[0]?.targetId || '',
        );
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    void policiesApi
      .listTargets()
      .then((list) => {
        if (cancelled) return;
        setTargets(list);
        setTargetId((prev) => prev || list[0]?.targetId || '');
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const handleTargetsUpdated = () => {
      void refreshTargets();
    };
    window.addEventListener(TARGETS_UPDATED_EVENT, handleTargetsUpdated);
    return () => {
      window.removeEventListener(TARGETS_UPDATED_EVENT, handleTargetsUpdated);
    };
  }, [refreshTargets]);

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
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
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

  const handleRetriage = async (clusterId: string) => {
    setRetriageBusyId(clusterId);
    setScenarioNote(null);
    try {
      const res = await shieldApi.retriageAnomaly(clusterId);
      setAnomalies((prev) =>
        prev.map((item) => (item.id === clusterId ? res.cluster : item)),
      );
      showToast(`Re-triage completed (${res.outcome}).`);
    } catch (err) {
      setScenarioNote(err instanceof Error ? err.message : 'Re-triage failed');
    } finally {
      setRetriageBusyId(null);
    }
  };

  return (
    <section className="af-island space-y-4 p-5" data-testid="gateway-monitor">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[#26262f] pb-3">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
          <Activity className="h-3.5 w-3.5 text-emerald-400" /> Shield Gateway monitoring
        </h2>
        <div className="flex items-center gap-2">
          <select
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            className={INPUT_CLASS}
            aria-label="Monitored target"
          >
            {targets.map((t) => (
              <option key={t.id} value={t.targetId}>
                {t.targetId}
              </option>
            ))}
          </select>
          {demoEnabled === true && (
            <Button
              variant="secondary"
              disabled={!isOrgAdmin || !targetId || scenarioBusy}
              onClick={() => void runScenario()}
              title={isOrgAdmin ? 'Demo only (ANTFLOW_DEMO=1)' : 'org_admin required'}
            >
              <FlaskConical className="h-3.5 w-3.5" /> Run slow-fix canary (demo)
            </Button>
          )}
        </div>
      </div>

      {error && <p className="text-[0.75rem] text-rose-400">{error}</p>}
      {scenarioNote && <p className="text-[0.75rem] text-amber-300">{scenarioNote}</p>}

      {traffic && (
        <div className="space-y-3">
          <div className="af-subcard overflow-hidden">
            <dl className="grid grid-cols-2 divide-y divide-dashed divide-[#26262f] text-xs md:grid-cols-5 md:divide-x md:divide-y-0">
              <div className="p-3.5">
                <dt className="text-zinc-500">Requests / s (60s)</dt>
                <dd
                  className="mt-1 font-mono text-base font-semibold text-zinc-100 tabular-nums"
                  data-testid="monitor-rps"
                >
                  {traffic.rps}
                </dd>
              </div>
              <div className="p-3.5">
                <dt className="text-zinc-500">Blocked</dt>
                <dd className="mt-1 font-mono text-base font-semibold text-zinc-100 tabular-nums">
                  {traffic.blockedPct === null ? '—' : `${traffic.blockedPct}%`}
                </dd>
              </div>
              <div className="p-3.5">
                <dt className="text-zinc-500">Attacker passed</dt>
                <dd className="mt-1 font-mono text-base font-semibold text-rose-300 tabular-nums">
                  {traffic.attacker.succeeded}/{traffic.attacker.requests}
                </dd>
              </div>
              <div className="p-3.5">
                <dt className="text-zinc-500">Legit blocked</dt>
                <dd className="mt-1 font-mono text-base font-semibold text-zinc-100 tabular-nums">
                  {traffic.legit.blocked}/{traffic.legit.requests}
                </dd>
              </div>
              <div className="p-3.5">
                <dt className="text-zinc-500">Route</dt>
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
      )}

      <div>
        <div className="mb-1.5 text-[0.75rem] font-medium text-zinc-400">
          Recent detections ({detections.length})
        </div>
        {detections.length === 0 ? (
          <p className="text-[0.75rem] text-zinc-500">No blocked requests yet.</p>
        ) : (
          <div className="af-subcard max-h-56 divide-y divide-dashed divide-[#26262f] overflow-auto px-3.5 py-2 font-mono text-[0.75rem] text-zinc-400">
            {detections.map((d) => (
              <div key={d.id} className="flex gap-3 py-1.5">
                <span className="text-zinc-600">
                  {new Date(d.occurredAt).toLocaleTimeString()}
                </span>
                <span className="text-zinc-200">
                  {d.method} {d.path}
                </span>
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
            {anomalies.map((cluster) => {
              const evidencePills = extractEvidencePills(cluster.evidence);
              const triageRationale = extractAnomalyTriageRationale(cluster.triage);
              const triageCwe =
                cluster.triage && typeof cluster.triage.cweId === 'string'
                  ? cluster.triage.cweId
                  : null;
              const isRetriaging = retriageBusyId === cluster.id;

              return (
                <div
                  key={cluster.id}
                  data-testid={`anomaly-cluster-${cluster.id}`}
                  className="flex flex-wrap items-start justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusPill status={cluster.kind} subtle />
                      <span className="font-mono text-[0.75rem] text-zinc-300">
                        {cluster.path}
                      </span>
                      <StatusPill status={cluster.triageLabel ?? cluster.status} subtle />
                      {triageCwe && (
                        <span className="rounded-full border border-[#2c2c35] bg-[#18181f] px-2 py-0.5 font-mono text-[0.65rem] text-zinc-400">
                          {triageCwe}
                        </span>
                      )}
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
                    {triageRationale && (
                      <p
                        data-testid={`anomaly-rationale-${cluster.id}`}
                        className="text-[0.75rem] leading-relaxed text-zinc-300"
                      >
                        <span className="font-medium text-zinc-400">AI Triage:</span>{' '}
                        {triageRationale}
                      </p>
                    )}
                    <div className="font-mono text-[0.6875rem] text-zinc-500 tabular-nums">
                      {cluster.eventCount} events · last seen{' '}
                      {new Date(cluster.lastSeenAt).toLocaleTimeString()}
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <Button
                      variant="secondary"
                      size="xs"
                      disabled={!isOrgAdmin || isRetriaging}
                      title={
                        isOrgAdmin
                          ? 'Re-run AI triage on this anomaly cluster'
                          : 'org_admin required'
                      }
                      onClick={() => void handleRetriage(cluster.id)}
                    >
                      <RefreshCw className={`h-3 w-3 ${isRetriaging ? 'animate-spin' : ''}`} />
                      {isRetriaging ? 'Re-triaging…' : 'Re-triage'}
                    </Button>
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
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
