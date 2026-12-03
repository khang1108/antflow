import type { BlackboardEntryDto } from '@/shared/api/campaignsApi';
import { BOARD_KINDS } from './campaignRecordedEvents';

export interface BoardLane {
  id: string;
  label: string;
}

export interface BoardDot {
  entry: BlackboardEntryDto;
  lane: number;
  /** Ordinal position in recorded order: entries written in the same second never overlap. */
  column: number;
}

export interface BoardLink {
  kind: 'playbook' | 'hint';
  from: { lane: number; column: number };
  to: { lane: number; column: number };
}

export interface BoardLayout {
  lanes: BoardLane[];
  dots: BoardDot[];
  links: BoardLink[];
  /** Time labels, one where the minute changes. */
  ticks: { column: number; label: string }[];
}

const ENGINEER = 'engineer';
const LEAD = 'red-lead';
const ORCHESTRATOR = 'orchestrator';

/** Every human author shares one lane: hints come from engineers, not from an agent. */
export const boardLaneOf = (author: string) => (author.startsWith('human:') ? ENGINEER : author);

const minuteLabel = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/**
 * The shared board as swimlanes: one lane per author (engineer on top, red-lead next, the
 * orchestrator last), entries in recorded order. Entries on the same playbook are linked across
 * lanes; an engineer hint is linked to red-lead, the agent hints are addressed to.
 */
export function buildBoardLayout(entries: readonly BlackboardEntryDto[]): BoardLayout {
  const board = entries.filter((entry) => BOARD_KINDS.has(entry.kind)).sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  const firstSeen = [...new Set(board.map((entry) => boardLaneOf(entry.authorAgent)))];
  const rank = (id: string) => (id === ENGINEER ? 0 : id === LEAD ? 1 : id === ORCHESTRATOR ? 3 : 2);
  const laneIds = [...firstSeen].sort((a, b) => rank(a) - rank(b) || firstSeen.indexOf(a) - firstSeen.indexOf(b));
  const laneIndex = new Map(laneIds.map((id, index) => [id, index]));
  const lanes = laneIds.map((id) => ({ id, label: id }));

  const dots: BoardDot[] = board.map((entry, column) => ({ entry, column, lane: laneIndex.get(boardLaneOf(entry.authorAgent))! }));

  const links: BoardLink[] = [];
  const lastOnPlaybook = new Map<string, BoardDot>();
  const leadLane = laneIndex.get(LEAD);
  for (const dot of dots) {
    const playbook = dot.entry.relatedPlaybookId;
    if (playbook) {
      const previous = lastOnPlaybook.get(playbook);
      // Same-lane neighbours already read as one thread along the lane.
      if (previous && previous.lane !== dot.lane) {
        links.push({ kind: 'playbook', from: { lane: previous.lane, column: previous.column }, to: { lane: dot.lane, column: dot.column } });
      }
      lastOnPlaybook.set(playbook, dot);
    }
    if (dot.entry.kind === 'human_hint' && leadLane !== undefined && leadLane !== dot.lane) {
      links.push({ kind: 'hint', from: { lane: dot.lane, column: dot.column }, to: { lane: leadLane, column: dot.column } });
    }
  }

  const ticks: BoardLayout['ticks'] = [];
  dots.forEach((dot, index) => {
    const label = minuteLabel(dot.entry.createdAt);
    if (index === 0 || label !== minuteLabel(dots[index - 1]!.entry.createdAt)) ticks.push({ column: dot.column, label });
  });

  return { lanes, dots, links, ticks };
}
