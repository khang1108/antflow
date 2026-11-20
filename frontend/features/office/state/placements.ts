import type { DigitalWorker } from '@domain/index';
import { WORKSTATION_PAIRS } from '../simulation/floorPlan';

export const OFFICE_PLACEMENTS_STORAGE_KEY = 'antflow-office-placements-v1';
export const OFFICE_WORKER_DRAG_MIME = 'application/antflow-office-worker-id';

/** Maps persistent Studio `workerId` -> `deskAnchorId` (`desk-a-01`..`desk-b-05`). */
export type OfficePlacementMap = Record<string, string>;

const VALID_DESK_IDS = new Set(WORKSTATION_PAIRS.map((p) => p.deskAnchorId));

export function sanitizePlacements(
  raw: OfficePlacementMap,
  validWorkerIds: ReadonlySet<string>,
): OfficePlacementMap {
  const result: OfficePlacementMap = {};
  const claimedDesks = new Set<string>();

  for (const [workerId, deskAnchorId] of Object.entries(raw)) {
    if (!validWorkerIds.has(workerId)) continue;
    if (!VALID_DESK_IDS.has(deskAnchorId)) continue;
    if (claimedDesks.has(deskAnchorId)) continue;
    claimedDesks.add(deskAnchorId);
    result[workerId] = deskAnchorId;
  }

  return result;
}

export function saveOfficePlacements(placements: OfficePlacementMap): void {
  try {
    localStorage.setItem(OFFICE_PLACEMENTS_STORAGE_KEY, JSON.stringify(placements));
  } catch {
    // Ignore storage quota errors in preview
  }
}

export function loadInitialPlacements(
  studioWorkers: readonly DigitalWorker[],
): OfficePlacementMap {
  const validIds = new Set(studioWorkers.map((w) => w.id));

  try {
    const raw = localStorage.getItem(OFFICE_PLACEMENTS_STORAGE_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return sanitizePlacements(parsed as OfficePlacementMap, validIds);
      }
      return {};
    }
  } catch {
    // Fall back to seeding initial workers once
  }

  const seeded: OfficePlacementMap = {};
  const limit = Math.min(studioWorkers.length, WORKSTATION_PAIRS.length);
  for (let i = 0; i < limit; i++) {
    seeded[studioWorkers[i]!.id] = WORKSTATION_PAIRS[i]!.deskAnchorId;
  }
  saveOfficePlacements(seeded);
  return seeded;
}
