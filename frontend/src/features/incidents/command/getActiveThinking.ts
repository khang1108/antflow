import type { IncidentStreamEvent } from "@/shared/api/incidentsApi";
import { THINKING_TTL_MS } from "./incidentCommandState";

export function getActiveThinking(liveEvents: IncidentStreamEvent[], nowMs: number) {
  const activeThinking = (() => {
    const activeByKey = new Map<string, { role: string; round?: number; }>();
    for (const ev of liveEvents) {
      if (ev.eventType !== 'AGENT_THINKING_STARTED' && ev.eventType !== 'AGENT_THINKING_FINISHED') continue;
      const payload = ev.payload ?? {};
      const role = typeof payload.role === 'string' ? payload.role : 'agent';
      const round = typeof payload.round === 'number' ? payload.round : undefined;
      const key = `${role}:${typeof payload.findingKey === 'string' ? payload.findingKey : ''}:${round ?? ''}`;
      if (ev.eventType === 'AGENT_THINKING_STARTED') {
        const ts = ev.occurredAt ?? ev.createdAt;
        const startedMs = ts ? Date.parse(ts) : Number.NaN;
        if (Number.isFinite(startedMs) && nowMs - startedMs > THINKING_TTL_MS) continue;
        activeByKey.set(key, { role, round });
      } else {
        activeByKey.delete(key);
      }
    }
    const items = [...activeByKey.values()];
    return items.length > 0 ? items[items.length - 1] : null;
  })();
  return { activeThinking };
}
