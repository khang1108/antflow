import type { OfficeWorkerEvent } from '../model/types';

export class EventNormalizer {
  private readonly seenOrder: string[] = [];
  private readonly seenSet = new Set<string>();
  private readonly lastTimestampByWorker = new Map<string, number>();
  private readonly maxSeenIds: number;

  constructor(maxSeenIds = 1000) {
    this.maxSeenIds = maxSeenIds;
  }

  normalize(event: OfficeWorkerEvent): {
    accepted: boolean;
    reason?: 'duplicate' | 'out_of_order';
  } {
    if (this.seenSet.has(event.eventId)) {
      return { accepted: false, reason: 'duplicate' };
    }

    const parsedTs = Date.parse(event.timestamp);
    const tsMs = Number.isFinite(parsedTs) ? parsedTs : Date.now();
    const prevTs = this.lastTimestampByWorker.get(event.workerId);
    if (prevTs !== undefined && tsMs < prevTs) {
      return { accepted: false, reason: 'out_of_order' };
    }

    this.seenSet.add(event.eventId);
    this.seenOrder.push(event.eventId);
    if (this.seenOrder.length > this.maxSeenIds) {
      const oldest = this.seenOrder.shift();
      if (oldest) {
        this.seenSet.delete(oldest);
      }
    }

    this.lastTimestampByWorker.set(event.workerId, tsMs);
    return { accepted: true };
  }

  reset(): void {
    this.seenOrder.length = 0;
    this.seenSet.clear();
    this.lastTimestampByWorker.clear();
  }
}
