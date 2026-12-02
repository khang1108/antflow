import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { IncidentActivityMeta } from '../incidentActivity';
import type { WarRoomMessage } from './types';
import { projectSingleEvent } from './projectEvent';

/**
 * One-Way Projection (Spec v6.2 §6.9, Threat #25):
 * Projects redacted SSE `runtime_events` from one or more incidents into a chronological
 * SOC War Room Group Chat stream for human operators. Backend LLM prompt builders never read it.
 */
export function buildWarRoomMessages(
  eventsByIncident: Readonly<Record<string, readonly IncidentStreamEvent[]>>,
  metaByIncident: Readonly<Record<string, IncidentActivityMeta>>,
  options: { incidentId?: string | null; roleTitle?: string | null; maxMessages?: number } = {},
): WarRoomMessage[] {
  const maxMessages = options.maxMessages ?? 80;
  const incidentIds = options.incidentId
    ? [options.incidentId]
    : Object.keys(eventsByIncident);

  const out: WarRoomMessage[] = [];
  for (const incidentId of incidentIds) {
    const events = eventsByIncident[incidentId] ?? [];
    const title = metaByIncident[incidentId]?.incidentTitle ?? incidentId;
    for (const event of events) {
      const projected = projectSingleEvent(event, incidentId, title);
      if (!projected) continue;
      if (options.roleTitle && projected.roleTitle !== options.roleTitle) continue;
      out.push(projected);
    }
  }

  out.sort((a, b) => {
    const tDiff = Date.parse(a.timestamp) - Date.parse(b.timestamp);
    if (Number.isFinite(tDiff) && tDiff !== 0) return tDiff;
    return a.sequenceNumber - b.sequenceNumber;
  });

  return out.slice(-maxMessages);
}
