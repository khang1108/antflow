import { TARGETS_UPDATED_EVENT } from '@/features/repositories/repositories.utils';
import { AnomalyClusters } from '@/features/watchdog/gateway/AnomalyClusters';
import { GatewayTraffic } from '@/features/watchdog/gateway/GatewayTraffic';
import { policiesApi, type SecurityTargetSummary } from '@/shared/api/policiesApi';
import {
  shieldApi,
  type AnomalyClusterDto,
  type TrafficSummary
} from '@/shared/api/shieldApi';
import { useAppStore } from '@/store/useAppStore';
import type { TrafficEvent } from '@contracts/index';
import { Activity } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

const POLL_MS = 3000;
const INPUT_CLASS = 'af-capsule-select h-8';

export interface GatewayMonitorPanelProps {
  onOpenIncident: (incidentId: string) => void;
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
  initialTargetId = '',
  initialTargets = [],
  initialTraffic = null,
  initialDetections = [],
  initialAnomalies = [],
}: GatewayMonitorPanelProps) {
  const isOrgAdmin = useAppStore((s) =>
    (s.authSession?.principal.roles ?? []).includes('org_admin'),
  );
  const showToast = useAppStore((s) => s.showToast);

  const [targets, setTargets] = useState<SecurityTargetSummary[]>(initialTargets);
  const [targetId, setTargetId] = useState(
    initialTargetId || initialTargets[0]?.targetId || '',
  );
  const [traffic, setTraffic] = useState<TrafficSummary | null>(initialTraffic);
  const [detections, setDetections] = useState<TrafficEvent[]>(initialDetections);
  const [anomalies, setAnomalies] = useState<AnomalyClusterDto[]>(initialAnomalies);
  const [error, setError] = useState<string | null>(null);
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
        if(cancelled) return;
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
    if(!targetId) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const [summary, recent, clusters] = await Promise.all([
          shieldApi.getTraffic(targetId),
          shieldApi.getDetections(targetId, 20),
          shieldApi.getAnomalies(targetId, 10),
        ]);
        if(cancelled) return;
        setTraffic(summary);
        setDetections(recent);
        setAnomalies(clusters);
        setError(null);
      } catch(err) {
        if(!cancelled) setError(err instanceof Error ? err.message : 'Monitoring unavailable');
      }
    };
    void tick();
    const timer = window.setInterval(() => void tick(), POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [targetId]);

  const handleRetriage = async (clusterId: string) => {
    setRetriageBusyId(clusterId);
    setScenarioNote(null);
    try {
      const res = await shieldApi.retriageAnomaly(clusterId);
      setAnomalies((prev) =>
        prev.map((item) => (item.id === clusterId ? res.cluster : item)),
      );
      showToast(`Re-triage completed (${res.outcome}).`);
    } catch(err) {
      setScenarioNote(err instanceof Error ? err.message : 'Re-triage failed');
    } finally {
      setRetriageBusyId(null);
    }
  };

  return (
    <section className="af-island space-y-4 p-5" data-testid="gateway-monitor">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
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
        </div>
      </div>

      {error && <p className="text-[0.75rem] text-rose-400">{error}</p>}
      {scenarioNote && <p className="text-[0.75rem] text-amber-300">{scenarioNote}</p>}

      {traffic && (
        <GatewayTraffic
          traffic={traffic}
        />
      )}

      <div>
        <div className="mb-1.5 text-[0.75rem] font-medium text-zinc-400">
          Recent detections ({detections.length})
        </div>
        {detections.length === 0 ? (
          <p className="text-[0.75rem] text-zinc-400">No blocked requests yet.</p>
        ) : (
          <div className="af-subcard max-h-56 divide-y divide-dashed divide-[var(--border-subtle-strong)] overflow-auto px-3.5 py-2 font-mono text-[0.75rem] text-zinc-400">
            {detections.map((d) => (
              <div key={d.id} className="flex gap-3 py-1.5">
                <span className="text-zinc-400">
                  {new Date(d.occurredAt).toLocaleTimeString()}
                </span>
                <span className="text-zinc-200">
                  {d.method} {d.path}
                </span>
                <span>{d.status}</span>
                <span className="text-amber-300">{d.blockedByRuleId}</span>
                {d.demoActor && <span className="text-zinc-400">{d.demoActor}</span>}
              </div>
            ))}
          </div>
        )}
      </div>

      <AnomalyClusters
        anomalies={anomalies}
        retriageBusyId={retriageBusyId}
        isOrgAdmin={isOrgAdmin}
        handleRetriage={handleRetriage}
        onOpenIncident={onOpenIncident}
      />
    </section>
  );
}
