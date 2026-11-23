export function createOutboxDispatcherJob(dispatcher: { dispatchPending(limit?: number): Promise<void> }, intervalMs = 1000) {
  let timer: ReturnType<typeof setInterval> | undefined;
  let running: Promise<void> | undefined;
  async function tick() {
    if (running) return running;
    running = dispatcher.dispatchPending();
    try { await running; } finally { running = undefined; }
  }
  return {
    tick,
    start() {
      if (timer) return;
      timer = setInterval(() => { void tick().catch(() => { /* Retry on the next tick; transaction rolled back. */ }); }, intervalMs);
      timer.unref();
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = undefined;
      await running;
    },
  };
}
