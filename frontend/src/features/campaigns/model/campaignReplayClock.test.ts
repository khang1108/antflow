import { afterEach, describe, expect, it, vi } from 'vitest';
import { createCampaignReplayClock } from './campaignReplayClock';

afterEach(() => vi.useRealTimers());
describe('single local replay clock', () => {
  it('advances exactly once per tick and pauses at end, manual pause, hidden document and disposal', () => {
    vi.useFakeTimers();
    const clock = createCampaignReplayClock(); const advance = vi.fn();
    clock.configure({ cursor: 0, eventCount: 3, eligible: true, onAdvance: advance });
    clock.play(); clock.play();
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(1800);
    expect(advance.mock.calls).toEqual([[1], [2]]);
    expect(clock.getSnapshot()).toBe(false); expect(vi.getTimerCount()).toBe(0);
    clock.configure({ cursor: 0, eventCount: 5, eligible: true, onAdvance: advance });
    clock.play(); clock.pause(); clock.play();
    expect(vi.getTimerCount()).toBe(1);
    clock.setVisible(false); expect(vi.getTimerCount()).toBe(0);
    clock.setVisible(true); expect(clock.getSnapshot()).toBe(false);
    clock.play(); clock.configure({ cursor: 0, eventCount: 5, eligible: false, onAdvance: advance });
    expect(vi.getTimerCount()).toBe(0);
    clock.configure({ cursor: null, eventCount: 5, eligible: true, onAdvance: advance });
    clock.play(); expect(vi.getTimerCount()).toBe(0);
  });
});
