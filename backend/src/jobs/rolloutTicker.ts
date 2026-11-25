/** Drives canary evaluation: every active rollout is evaluated once per tick (default 1s). */
export function createRolloutTicker(controller: { tickAll(): Promise<void> }, intervalMs = 1000) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let running: Promise<void> | undefined;
  async function tick() {
    if (running) return running;
    running = controller.tickAll();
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
    },
  };
}
