import type {
  BlackboardEntryDto,
  CampaignAgentRunDto,
  CampaignDetailDto,
} from '@/shared/api/campaignsApi';

/** Blackboard kinds shown on the Board; `note` entries are agent run digests and stay with their run. */
export const BOARD_KINDS: ReadonlySet<BlackboardEntryDto['kind']> = new Set(['hypothesis', 'probe_result', 'hint', 'human_hint', 'escalation']);

export const ENTRY_TITLES: Record<BlackboardEntryDto['kind'], string> = {
  note: 'Note',
  hypothesis: 'Hypothesis',
  probe_result: 'Probe result',
  hint: 'Hint',
  escalation: 'Escalation',
  human_hint: 'Engineer hint',
};

/** One recorded moment of the campaign the replay can stop at. */
export interface ReplayEvent {
  id: string;
  /** ISO timestamp the event is ordered by. */
  at: string;
  /** Display time. */
  time: string;
  title: string;
}

const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString();

/** The run of `agent` that was open at `at`, so an entry or candidate can be attributed to its run. */
export function runAt(runs: readonly CampaignAgentRunDto[], agent: string, at: string): CampaignAgentRunDto | undefined {
  const candidates = runs.filter((run) => run.agent === agent && run.startedAt <= at && (run.finishedAt === null || run.finishedAt >= at));
  return candidates.at(-1) ?? runs.filter((run) => run.agent === agent && run.startedAt <= at).at(-1);
}

/** Every recorded run start/end, board entry, candidate and judge verdict, in recorded order. */
export function buildReplayEvents(detail: CampaignDetailDto): ReplayEvent[] {
  const { agentRuns, entries, candidates, judgeSessions } = detail;
  // rank breaks ties inside one timestamp: starts first, what happens during a run, then ends.
  const pending: (ReplayEvent & { rank: number })[] = [];
  const push = (id: string, at: string, rank: number, title: string) => pending.push({ id, at, rank, time: timeLabel(at), title });
  for (const run of agentRuns) {
    push(`run-start:${run.id}`, run.startedAt, 0, `${run.agent} started`);
    if (run.finishedAt !== null) push(`run-end:${run.id}`, run.finishedAt, 2, `${run.agent} ${(run.stopReason ?? 'finished').replace(/_/g, ' ')}`);
  }
  for (const entry of entries) push(`entry:${entry.id}`, entry.createdAt, 1, `${entry.authorAgent}: ${ENTRY_TITLES[entry.kind].toLowerCase()}`);
  for (const candidate of candidates) push(`candidate:${candidate.id}`, candidate.submittedAt, 1, `Candidate: ${candidate.title}`);
  for (const sessions of Object.values(judgeSessions)) {
    for (const { session } of sessions) {
      if (session.finishedAt === null || session.verdict === null) continue;
      push(`judge:${session.id}`, session.finishedAt, 1, `Judge ${session.purpose}: ${session.verdict.replace(/_/g, ' ')}`);
    }
  }
  pending.sort((a, b) => a.at.localeCompare(b.at) || a.rank - b.rank || a.id.localeCompare(b.id));
  return pending.map(({ id, at, time, title }) => ({ id, at, time, title }));
}
