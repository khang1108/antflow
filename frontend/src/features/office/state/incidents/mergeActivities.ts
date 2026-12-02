import type { WorkerIncidentActivity, IncidentActivityMeta } from './types';
import { STATUS_PRIORITY } from './constants';
import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import { deriveIncidentActivity } from './deriveActivity';

/**
 * Merges activity maps from multiple concurrent incidents using status priority
 * (`error > waiting > working > collaborating > meeting > completed > idle`) so an older
 * finished incident never overwrites an active worker.
 */
export function mergeIncidentActivities(
  maps: readonly Record<string, WorkerIncidentActivity>[],
): Record<string, WorkerIncidentActivity> {
  const merged: Record<string, WorkerIncidentActivity> = {};
  for (const map of maps) {
    for (const [key, next] of Object.entries(map)) {
      const prev = merged[key];
      if (!prev) {
        merged[key] = next;
        continue;
      }
      const nextPriority = STATUS_PRIORITY[next.status];
      const prevPriority = STATUS_PRIORITY[prev.status];
      if (nextPriority > prevPriority) {
        merged[key] = next;
        continue;
      }
      if (nextPriority === prevPriority) {
        const nextMs = next.updatedAt ? Date.parse(next.updatedAt) : Number.NaN;
        const prevMs = prev.updatedAt ? Date.parse(prev.updatedAt) : Number.NaN;
        if (Number.isFinite(nextMs) && Number.isFinite(prevMs) && nextMs < prevMs) {
          continue;
        }
        merged[key] = next;
      }
    }
  }
  return merged;
}

export interface TargetIncidentSlice {
  meta?: IncidentActivityMeta;
  events: readonly IncidentStreamEvent[];
}

/**
 * Groups and merges per-role incident activity cleanly per `targetId` across all tracked
 * incidents for that target, annotating each entry with `targetId` and latest `updatedAt`.
 */
export function groupIncidentActivitiesByTarget(
  slices: readonly TargetIncidentSlice[],
  nowMs: number,
): Record<string, Record<string, WorkerIncidentActivity>> {
  const byTarget = new Map<string, Record<string, WorkerIncidentActivity>[]>();

  for (const slice of slices) {
    const targetId = slice.meta?.targetId;
    if (!targetId) continue;

    const sorted = [...slice.events].sort((a, b) => a.sequenceNumber - b.sequenceNumber);
    const derived = deriveIncidentActivity(sorted, nowMs, slice.meta);
    const lastEvent = sorted[sorted.length - 1];
    const latestUpdatedAt =
      (lastEvent ? (lastEvent.occurredAt ?? lastEvent.createdAt) : undefined) ??
      slice.meta?.updatedAt;

    const annotated: Record<string, WorkerIncidentActivity> = {};
    for (const [roleKey, entry] of Object.entries(derived)) {
      annotated[roleKey] = {
        ...entry,
        targetId: entry.targetId ?? targetId,
        ...(latestUpdatedAt && !entry.updatedAt ? { updatedAt: latestUpdatedAt } : {}),
      };
    }

    const bucket = byTarget.get(targetId) ?? [];
    bucket.push(annotated);
    byTarget.set(targetId, bucket);
  }

  const out: Record<string, Record<string, WorkerIncidentActivity>> = {};
  for (const [targetId, maps] of byTarget) {
    out[targetId] = mergeIncidentActivities(maps);
  }
  return out;
}
