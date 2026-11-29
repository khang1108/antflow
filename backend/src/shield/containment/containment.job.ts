import type { Clock } from '../../core/security';

/** Expires due containments and flushes detection-rule hit counters. */
export function createContainmentJob(
  containment: { expireDue(nowIso: string): Promise<number>; flushHits(): Promise<void> },
  clock: Clock,
  intervalMs = 5000,
) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let running: Promise<void> | undefined;
  async function tick() {
    if (running) return running;
    running = (async () => {
      await containment.flushHits();
      await containment.expireDue(clock.now().toISOString());
    })();
    try { await running; } finally { running = undefined; }
  }
  return {
    tick,
    start() {
      if (timer) return;
      timer = setInterval(() => { void tick().catch(() => { /* Retried on the next tick. */ }); }, intervalMs);
      timer.unref();
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
      await running?.catch(() => undefined);
      await containment.flushHits().catch(() => undefined);
    },
  };
}
