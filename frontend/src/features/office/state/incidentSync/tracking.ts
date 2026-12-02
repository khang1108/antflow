import type { IncidentStatus } from '@contracts/index';
import type { ConnectionState } from '../../model/types';
import { type IncidentStreamEvent, incidentsApi } from '@/shared/api/incidentsApi';
import { type IncidentActivityMeta, FAILURE_VISIBLE_MS } from '../incidentActivity';
import { type AuditRunDto, type RuntimeStatusDto, securityApi } from '@/shared/api/securityApi';

export const POLL_MS = 4_000;

export const TICK_MS = 15_000;

export const MAX_EVENTS_PER_INCIDENT = 200;

export const TERMINAL: ReadonlySet<IncidentStatus> = new Set([
  'not_affected',
  'not_reachable',
  'unsupported_runtime',
  'not_exploitable',
  'inconclusive',
  'resolved',
  'failed',
  'cancelled',
]);

export function startIncidentTracking(
  streams: Map<string, () => void>,
  setConnectionState: React.Dispatch<React.SetStateAction<ConnectionState>>,
  setEventsByIncident: React.Dispatch<React.SetStateAction<Record<string, IncidentStreamEvent[]>>>,
  setMetaByIncident: React.Dispatch<React.SetStateAction<Record<string, IncidentActivityMeta>>>,
  setRunningAudits: React.Dispatch<React.SetStateAction<AuditRunDto[]>>,
  setRuntimeStatus: React.Dispatch<React.SetStateAction<RuntimeStatusDto | null>>,
  setNowMs: React.Dispatch<React.SetStateAction<number>>,
): () => void {
  let cancelled = false;

  const openStream = (incidentId: string) => {
    if (streams.has(incidentId)) return;
    const stop = incidentsApi.streamEvents(
      incidentId,
      0,
      (event) => {
        setConnectionState('live');
        setEventsByIncident((prev) => {
          const current = prev[incidentId] ?? [];
          if (current.some((e) => e.sequenceNumber === event.sequenceNumber && e.eventType === event.eventType)) {
            return prev;
          }
          return { ...prev, [incidentId]: [...current, event].slice(-MAX_EVENTS_PER_INCIDENT) };
        });
      },
      () => {
        streams.delete(incidentId);
        if (!cancelled) setConnectionState('reconnecting');
      },
    );
    streams.set(incidentId, stop);
  };

  const poll = async () => {
    try {
      const [incidents, auditsRes, runtimeRes] = await Promise.all([
        incidentsApi.list(),
        securityApi.listAudits(5).catch(() => null),
        securityApi.getRuntimeStatus().catch(() => null),
      ]);
      if (cancelled) return;
      setConnectionState('live');
      if (auditsRes) {
        setRunningAudits(auditsRes.auditRuns.filter((r) => r.status === 'running'));
      }
      if (runtimeRes) {
        setRuntimeStatus(runtimeRes);
      }

      const now = Date.now();
      const wanted = new Set<string>();
      const nextMeta: Record<string, IncidentActivityMeta> = {};

      for (const incident of incidents) {
        const closedRecently =
          TERMINAL.has(incident.status) && now - Date.parse(incident.updatedAt) <= FAILURE_VISIBLE_MS;
        if (!TERMINAL.has(incident.status) || closedRecently) {
          wanted.add(incident.id);
          nextMeta[incident.id] = {
            incidentId: incident.id,
            incidentTitle: incident.title,
            incidentStatus: incident.status,
            targetId: incident.targetId,
            updatedAt: incident.updatedAt,
          };
        }
      }
      if (wanted.size < 3) {
        const recentTerminal = incidents
          .filter((inc) => !wanted.has(inc.id))
          .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
          .slice(0, 3 - wanted.size);
        for (const incident of recentTerminal) {
          wanted.add(incident.id);
          nextMeta[incident.id] = {
            incidentId: incident.id,
            incidentTitle: incident.title,
            incidentStatus: incident.status,
            targetId: incident.targetId,
            updatedAt: incident.updatedAt,
          };
        }
      }

      setMetaByIncident(nextMeta);
      for (const id of wanted) openStream(id);
      for (const [id, stop] of streams) {
        if (!wanted.has(id)) {
          stop();
          streams.delete(id);
        }
      }
      setEventsByIncident((prev) => {
        const kept = Object.entries(prev).filter(([id]) => wanted.has(id));
        return kept.length === Object.keys(prev).length ? prev : Object.fromEntries(kept);
      });
    } catch {
      if (!cancelled) setConnectionState('reconnecting');
    }
  };

  void poll();
  const pollTimer = window.setInterval(() => void poll(), POLL_MS);
  const tickTimer = window.setInterval(() => setNowMs(Date.now()), TICK_MS);
  return () => {
    cancelled = true;
    window.clearInterval(pollTimer);
    window.clearInterval(tickTimer);
    for (const stop of streams.values()) stop();
    streams.clear();
  };
}
