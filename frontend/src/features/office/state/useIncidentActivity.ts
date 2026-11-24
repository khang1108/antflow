import { useEffect, useMemo, useRef, useState } from 'react';
import { incidentsApi, type IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { IncidentStatus } from '@contracts/index';
import {
  FAILURE_VISIBLE_MS,
  deriveIncidentActivity,
  type WorkerIncidentActivity,
} from './incidentActivity';

const POLL_MS = 4_000;
const TICK_MS = 15_000;
const MAX_EVENTS_PER_INCIDENT = 200;

const TERMINAL: ReadonlySet<IncidentStatus> = new Set([
  'not_affected',
  'not_reachable',
  'unsupported_runtime',
  'not_exploitable',
  'resolved',
  'failed',
  'cancelled',
]);

/**
 * Follows the org's live incidents so the 3D office shows who is working on them. Streams every
 * non-terminal incident (plus one that closed moments ago, to show a failure) and derives status
 * from AGENT_THINKING_* / AUDIT_FAILED events.
 */
export function useIncidentActivity(enabled: boolean): Record<string, WorkerIncidentActivity> {
  const [eventsByIncident, setEventsByIncident] = useState<Record<string, IncidentStreamEvent[]>>({});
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
          setEventsByIncident((prev) => {
            const current = prev[incidentId] ?? [];
            if (current.some((e) => e.sequenceNumber === event.sequenceNumber && e.eventType === event.eventType)) {
              return prev;
            }
            return { ...prev, [incidentId]: [...current, event].slice(-MAX_EVENTS_PER_INCIDENT) };
          });
        },
        () => {
          // Stream dropped: forget it so the next poll reopens it (replay is idempotent via dedupe).
          streams.delete(incidentId);
        },
      );
      streams.set(incidentId, stop);
    };

    const poll = async () => {
      try {
        const incidents = await incidentsApi.list();
        if (cancelled) return;
        const now = Date.now();
        const wanted = new Set<string>();
        for (const incident of incidents) {
          const closedRecently =
            TERMINAL.has(incident.status) && now - Date.parse(incident.updatedAt) <= FAILURE_VISIBLE_MS;
          if (!TERMINAL.has(incident.status) || closedRecently) wanted.add(incident.id);
        }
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
        // Office stays usable without incident data; the next poll retries.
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
    const merged: Record<string, WorkerIncidentActivity> = {};
    for (const events of Object.values(eventsByIncident)) {
      const sorted = [...events].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
      Object.assign(merged, deriveIncidentActivity(sorted, nowMs));
    }
    return merged;
  }, [eventsByIncident, nowMs]);
}
