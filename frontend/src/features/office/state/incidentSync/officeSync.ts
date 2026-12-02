import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import {
  type IncidentActivityMeta,
  type WorkerIncidentActivity,
  type TargetIncidentSlice,
  deriveIncidentActivity,
  deriveRoleTimeline,
  roleActivityKey,
  mergeIncidentActivities,
  groupIncidentActivitiesByTarget,
} from '../incidentActivity';
import type { AuditRunDto, RuntimeStatusDto } from '@/shared/api/securityApi';
import type { ConnectionState, OfficeActivityEntry } from '../../model/types';
import type { IncidentOfficeSyncResult } from './types';
import { buildWarRoomMessages } from '../warRoomChat';

export function deriveOfficeSync(
  eventsByIncident: Record<string, IncidentStreamEvent[]>,
  metaByIncident: Record<string, IncidentActivityMeta>,
  runningAudits: AuditRunDto[],
  runtimeStatus: RuntimeStatusDto | null,
  preparingTargets: Record<string, boolean>,
  connectionState: ConnectionState,
  nowMs: number,
): IncidentOfficeSyncResult {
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

  // Synthetic background signals for Audit runs, Watchdog ticks, and Docker sandbox image builds
  const extraActivity: Record<string, WorkerIncidentActivity> = {};
  for (const audit of runningAudits) {
    extraActivity[roleActivityKey('surface-mapper')] = {
      status: 'working',
      label: `Mapping CPG & threat model (${audit.targetId})`,
      stageRoom: 'red',
      targetId: audit.targetId,
      updatedAt: audit.startedAt,
    };
  }
  if (runtimeStatus?.watchdog.inFlight) {
    extraActivity[roleActivityKey('threat-intel-digest')] = {
      status: 'working',
      label: 'Scanning Dual-Radar Watchdog feeds',
      stageRoom: 'intel',
    };
  }
  const preparingIds = Object.keys(preparingTargets).filter((id) => preparingTargets[id]);
  if (preparingIds.length > 0) {
    const targetId = preparingIds[0]!;
    extraActivity[roleActivityKey('Blue Team')] = {
      status: 'working',
      label: `Building Docker sandbox image (${targetId})`,
      stageRoom: 'blue',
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
}
