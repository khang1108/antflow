import type { WarRoomMessage, WarRoomDaySection } from './types';

export const RUN_MAX_GAP_MS = 5 * 60_000;

export function toLocalDayKey(iso: string): { key: string; dt: Date } {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) {
    return { key: 'unknown', dt: new Date(0) };
  }
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return { key: `${y}-${m}-${d}`, dt };
}

export function formatDayPillLabel(dt: Date, nowIso?: string): string {
  if (dt.getTime() === 0) return 'Recent';
  const ref = nowIso ? new Date(nowIso) : new Date();
  if (
    !Number.isNaN(ref.getTime()) &&
    dt.getFullYear() === ref.getFullYear() &&
    dt.getMonth() === ref.getMonth() &&
    dt.getDate() === ref.getDate()
  ) {
    return 'Today';
  }
  return dt.toLocaleDateString('en-US', { month: 'long', day: 'numeric' });
}

/**
 * Groups chronological War Room messages into Telegram-style day sections and consecutive
 * sender runs (same role within 5 minutes on the same calendar day), computing per-bubble
 * position flags (`isFirstInRun`, `isLastInRun`, `showIncidentQuote`).
 */
export function groupWarRoomMessages(
  messages: readonly WarRoomMessage[],
  nowIso?: string,
): WarRoomDaySection[] {
  const sections: WarRoomDaySection[] = [];

  for (let i = 0; i < messages.length; i += 1) {
    const curr = messages[i]!;
    const { key: currDayKey, dt: currDt } = toLocalDayKey(curr.timestamp);

    let section = sections[sections.length - 1];
    if (!section || section.dayKey !== currDayKey) {
      section = {
        dayKey: currDayKey,
        dayLabel: formatDayPillLabel(currDt, nowIso),
        items: [],
      };
      sections.push(section);
    }

    const prev = i > 0 ? messages[i - 1] : undefined;
    const next = i + 1 < messages.length ? messages[i + 1] : undefined;

    const sameRunAsPrev = Boolean(
      prev &&
        prev.roleTitle === curr.roleTitle &&
        toLocalDayKey(prev.timestamp).key === currDayKey &&
        Math.abs(Date.parse(curr.timestamp) - Date.parse(prev.timestamp)) <= RUN_MAX_GAP_MS,
    );

    const sameRunAsNext = Boolean(
      next &&
        next.roleTitle === curr.roleTitle &&
        toLocalDayKey(next.timestamp).key === currDayKey &&
        Math.abs(Date.parse(next.timestamp) - Date.parse(curr.timestamp)) <= RUN_MAX_GAP_MS,
    );

    const showIncidentQuote = !sameRunAsPrev || prev?.incidentId !== curr.incidentId;

    section.items.push({
      message: curr,
      isFirstInRun: !sameRunAsPrev,
      isLastInRun: !sameRunAsNext,
      showIncidentQuote,
    });
  }

  return sections;
}
