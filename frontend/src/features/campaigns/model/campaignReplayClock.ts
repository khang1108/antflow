export interface ReplayClockContext { cursor: number | null; eventCount: number; eligible: boolean; onAdvance: (cursor: number) => void }

// One local data-playback clock, never an agent/execution action.
export function createCampaignReplayClock() {
  let context: ReplayClockContext = { cursor: null, eventCount: 0, eligible: false, onAdvance: () => undefined };
  let playing = false; let visible = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const pause = () => { if (timer !== undefined) clearTimeout(timer); timer = undefined; if (playing) { playing = false; listeners.forEach((listener) => listener()); } };
  const eligible = () => visible && context.eligible && context.cursor !== null && context.cursor < context.eventCount - 1;
  const schedule = () => {
    if (!playing || timer !== undefined) return;
    timer = setTimeout(() => {
      timer = undefined;
      if (!eligible() || context.cursor === null) { pause(); return; }
      const next = context.cursor + 1;
      context = { ...context, cursor: next };
      context.onAdvance(next);
      if (next >= context.eventCount - 1) pause(); else schedule();
    }, 900);
  };
  return {
    getSnapshot: () => playing,
    subscribe: (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    configure: (next: ReplayClockContext) => { context = next; if (!eligible()) pause(); },
    setVisible: (next: boolean) => { visible = next; if (!visible) pause(); },
    play: () => { if (!eligible() || playing) return; playing = true; listeners.forEach((listener) => listener()); schedule(); },
    pause,
  };
}
export type CampaignReplayClock = ReturnType<typeof createCampaignReplayClock>;
