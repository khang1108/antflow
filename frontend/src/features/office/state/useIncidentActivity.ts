import { useEffect, useMemo, useRef, useState } from 'react';
import { incidentsApi, type IncidentStreamEvent } from '@/shared/api/incidentsApi';
import { securityApi, type AuditRunDto, type RuntimeStatusDto } from '@/shared/api/securityApi';
import type { IncidentStatus } from '@contracts/index';
import type { ConnectionState, OfficeActivityEntry } from '../model/types';
import {
  FAILURE_VISIBLE_MS,
  deriveIncidentActivity,
  deriveRoleTimeline,
  groupIncidentActivitiesByTarget,
  mergeIncidentActivities,
  roleActivityKey,
  type IncidentActivityMeta,
  type TargetIncidentSlice,
  type WorkerIncidentActivity,
} from './incidentActivity';
import { buildWarRoomMessages, type WarRoomMessage } from './warRoomChat';
import { useWorkforceStore } from '@/store/useWorkforceStore';

const POLL_MS = 4_000;
const TICK_MS = 15_000;
const MAX_EVENTS_PER_INCIDENT = 200;

export const SANDBOX_PREPARING_EVENT = 'antflow:sandbox-preparing';

export interface SandboxPreparingDetail {
  targetId: string;
  active: boolean;
}

const TERMINAL: ReadonlySet<IncidentStatus> = new Set([
  'not_affected',
  'not_reachable',
  'unsupported_runtime',
  'not_exploitable',
  'inconclusive',
  'resolved',
  'failed',
  'cancelled',
]);

export interface IncidentOfficeSyncResult {
  activityByRole: Record<string, WorkerIncidentActivity>;
  activitiesByTarget: Record<string, Record<string, WorkerIncidentActivity>>;
  recentEventsByRole: Record<string, OfficeActivityEntry[]>;
  warRoomMessages: WarRoomMessage[];
  trackedIncidents: IncidentActivityMeta[];
  connectionState: ConnectionState;
}

/**
 * Follows the org's live incidents, running code audits, Dual-Radar Watchdog ticks, and
 * container sandbox builds so all 8 Digital Workers move naturally across the 9 stage rooms.
 */
export function useIncidentActivity(enabled: boolean): IncidentOfficeSyncResult {
  const [eventsByIncident, setEventsByIncident] = useState<Record<string, IncidentStreamEvent[]>>({});
  const [metaByIncident, setMetaByIncident] = useState<Record<string, IncidentActivityMeta>>({});
  const [runningAudits, setRunningAudits] = useState<AuditRunDto[]>([]);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatusDto | null>(null);
  const [preparingTargets, setPreparingTargets] = useState<Record<string, boolean>>({});
  const [connectionState, setConnectionState] = useState<ConnectionState>('live');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const streamsRef = useRef(new Map<string, () => void>());

  useEffect(() => {
    if (!enabled) return;
    const handlePreparing = (event: Event) => {
      const detail = (event as CustomEvent<SandboxPreparingDetail>).detail;
      if (!detail?.targetId) return;
      setPreparingTargets((prev) => {
        if (detail.active) {
          return { ...prev, [detail.targetId]: true };
        }
        const next = { ...prev };
        delete next[detail.targetId];
        return next;
      });
    };
    window.addEventListener(SANDBOX_PREPARING_EVENT, handlePreparing);
    return () => window.removeEventListener(SANDBOX_PREPARING_EVENT, handlePreparing);
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const streams = streamsRef.current;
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
  }, [enabled]);

  const workers = useWorkforceStore((state) => state.workers);
  // Agent events carry the owning worker id; the office shows them on that worker's desk.
  const workerRoles = useMemo(() => new Map(workers.map((worker) => [worker.id, worker.role])), [workers]);

  return useMemo(() => {
    const incidentIds = new Set([...Object.keys(metaByIncident), ...Object.keys(eventsByIncident)]);
    const perIncidentActivities: Record<string, WorkerIncidentActivity>[] = [];
    const targetSlices: TargetIncidentSlice[] = [];
    const combinedTimelines: Record<string, OfficeActivityEntry[]> = {};

    for (const id of incidentIds) {
      const sorted = [...(eventsByIncident[id] ?? [])].sort(
        (a, b) => a.sequenceNumber - b.sequenceNumber,
      );
      const meta = metaByIncident[id];
      perIncidentActivities.push(deriveIncidentActivity(sorted, nowMs, meta, workerRoles));
      if (meta?.targetId) {
        targetSlices.push({ meta, events: sorted });
      }

      const roleTimeline = deriveRoleTimeline(sorted, id, workerRoles);
      for (const [roleKey, entries] of Object.entries(roleTimeline)) {
        const list = (combinedTimelines[roleKey] ??= []);
        list.push(...entries);
      }
    }

    // Synthetic background signals for Audit runs, Watchdog ticks, and Docker sandbox image builds
    const extraActivity: Record<string, WorkerIncidentActivity> = {};
    for (const audit of runningAudits) {
      extraActivity[roleActivityKey('Recon & Threat Modeler')] = {
        status: 'working',
        label: `Mapping CPG & threat model (${audit.targetId})`,
        stageRoom: 'knowledge_lab',
        targetId: audit.targetId,
        updatedAt: audit.startedAt,
      };
    }
    if (runtimeStatus?.watchdog.inFlight) {
      extraActivity[roleActivityKey('Threat Intel Analyst')] = {
        status: 'working',
        label: 'Scanning Dual-Radar Watchdog feeds',
        stageRoom: 'radar_tower',
      };
    }
    const preparingIds = Object.keys(preparingTargets).filter((id) => preparingTargets[id]);
    if (preparingIds.length > 0) {
      const targetId = preparingIds[0]!;
      extraActivity[roleActivityKey('Blue Team Engineer')] = {
        status: 'working',
        label: `Building Docker sandbox image (${targetId})`,
        stageRoom: 'docker_station',
        targetId,
      };
    }
    if (Object.keys(extraActivity).length > 0) {
      perIncidentActivities.push(extraActivity);
    }

    for (const roleKey of Object.keys(combinedTimelines)) {
      combinedTimelines[roleKey] = combinedTimelines[roleKey]!
        .sort((a, b) => Date.parse(b.timestamp) - Date.parse(a.timestamp))
        .slice(0, 12);
    }

    return {
      activityByRole: mergeIncidentActivities(perIncidentActivities),
      activitiesByTarget: groupIncidentActivitiesByTarget(targetSlices, nowMs),
      recentEventsByRole: combinedTimelines,
      warRoomMessages: buildWarRoomMessages(eventsByIncident, metaByIncident),
      trackedIncidents: Object.values(metaByIncident),
      connectionState,
    };
  }, [
    connectionState,
    eventsByIncident,
    metaByIncident,
    nowMs,
    preparingTargets,
    runningAudits,
    runtimeStatus,
    workerRoles,
  ]);
}
