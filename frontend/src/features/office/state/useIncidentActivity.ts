import { useEffect, useMemo, useRef, useState } from 'react';
import { incidentsApi, type IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { IncidentStatus } from '@contracts/index';
import type { ConnectionState, OfficeActivityEntry } from '../model/types';
import {
  FAILURE_VISIBLE_MS,
  deriveIncidentActivity,
  deriveRoleTimeline,
  groupIncidentActivitiesByTarget,
  mergeIncidentActivities,
  type IncidentActivityMeta,
  type TargetIncidentSlice,
  type WorkerIncidentActivity,
} from './incidentActivity';
import { buildWarRoomMessages, type WarRoomMessage } from './warRoomChat';

const POLL_MS = 4_000;
const TICK_MS = 15_000;
const MAX_EVENTS_PER_INCIDENT = 200;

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
 * Follows the org's live incidents so the 3D office shows who is working, collaborating, or
 * waiting for approval. Streams every non-terminal incident (plus one that closed moments ago)
 * and builds both current per-role status and chronological inspector timelines.
 */
export function useIncidentActivity(enabled: boolean): IncidentOfficeSyncResult {
  const [eventsByIncident, setEventsByIncident] = useState<Record<string, IncidentStreamEvent[]>>({});
  const [metaByIncident, setMetaByIncident] = useState<Record<string, IncidentActivityMeta>>({});
  const [connectionState, setConnectionState] = useState<ConnectionState>('live');
  const [nowMs, setNowMs] = useState(() => Date.now());
  const streamsRef = useRef(new Map<string, () => void>());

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
        const incidents = await incidentsApi.list();
        if (cancelled) return;
        setConnectionState('live');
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
        // Keep up to 3 recent incidents visible in the War Room even after they reach a terminal state.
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
      perIncidentActivities.push(deriveIncidentActivity(sorted, nowMs, meta));
      if (meta?.targetId) {
        targetSlices.push({ meta, events: sorted });
      }

      const roleTimeline = deriveRoleTimeline(sorted, id);
      for (const [roleKey, entries] of Object.entries(roleTimeline)) {
        const list = (combinedTimelines[roleKey] ??= []);
        list.push(...entries);
      }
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
  }, [connectionState, eventsByIncident, metaByIncident, nowMs]);
}
