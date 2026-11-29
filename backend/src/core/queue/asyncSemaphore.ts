/**
 * FIFO async semaphore limiting concurrent async work (sandbox runs, queued jobs) to `max`. A release
 * hands the freed slot directly to the next queued acquirer rather than
 * reopening it to everyone, so ordering is fair and `max` is never exceeded
 * even with bursts of concurrent callers.
 */
export class AsyncSemaphore {
  private available: number;
  private readonly queue: Array<() => void> = [];

  constructor(max: number) {
    this.available = Math.max(1, max);
  }

  acquire(): Promise<() => void> {
    if (this.available > 0) {
      this.available -= 1;
      return Promise.resolve(() => this.release());
    }
    return new Promise((resolve) => {
      this.queue.push(() => {
        this.available -= 1;
        resolve(() => this.release());
      });
    });
  }

  private release(): void {
    this.available += 1;
    const next = this.queue.shift();
    if (next) {
      next();
    }
  }
}
