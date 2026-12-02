import type { WorldAnchor, ZoneId } from '../../model/types';
import { OFFICE_ANCHORS, OFFICE_ANCHORS_BY_ID } from '../floorPlan';

export class OccupancyManager {
  private readonly anchors: readonly WorldAnchor[];
  private readonly anchorsById: ReadonlyMap<string, WorldAnchor>;
  private readonly anchorToWorker = new Map<string, string>();
  private readonly workerToAnchor = new Map<string, string>();

  constructor(anchors: readonly WorldAnchor[] = OFFICE_ANCHORS) {
    this.anchors = anchors;
    this.anchorsById = new Map(anchors.map((a) => [a.id, a]));
  }

  isOccupiedByOther(anchorId: string, workerId: string): boolean {
    const holder = this.anchorToWorker.get(anchorId);
    return holder !== undefined && holder !== workerId;
  }

  getOccupiedAnchor(workerId: string): WorldAnchor | null {
    const anchorId = this.workerToAnchor.get(workerId);
    if (!anchorId) return null;
    return this.anchorsById.get(anchorId) ?? OFFICE_ANCHORS_BY_ID.get(anchorId) ?? null;
  }

  release(workerId: string): void {
    const prevId = this.workerToAnchor.get(workerId);
    if (prevId) {
      this.anchorToWorker.delete(prevId);
      this.workerToAnchor.delete(workerId);
    }
  }

  acquire(workerId: string, preferredAnchorIds: readonly string[]): WorldAnchor | null {
    for (const anchorId of preferredAnchorIds) {
      const anchor = this.anchorsById.get(anchorId) ?? OFFICE_ANCHORS_BY_ID.get(anchorId);
      if (!anchor) continue;
      if (!this.isOccupiedByOther(anchor.id, workerId)) {
        this.release(workerId);
        this.anchorToWorker.set(anchor.id, workerId);
        this.workerToAnchor.set(workerId, anchor.id);
        return anchor;
      }
    }
    return null;
  }

  acquireByZone(
    workerId: string,
    zoneId: ZoneId,
    fallbackQueue = true,
  ): WorldAnchor | null {
    const zoneAnchorIds = this.anchors
      .filter((a) => a.zoneId === zoneId && a.interactionType !== 'desk')
      .map((a) => a.id);

    const acquired = this.acquire(workerId, zoneAnchorIds);
    if (acquired) return acquired;

    if (fallbackQueue) {
      const queueIds = this.anchors
        .filter((a) => a.interactionType === 'queue')
        .map((a) => a.id);
      return this.acquire(workerId, queueIds);
    }
    return null;
  }

  clear(): void {
    this.anchorToWorker.clear();
    this.workerToAnchor.clear();
  }
}
