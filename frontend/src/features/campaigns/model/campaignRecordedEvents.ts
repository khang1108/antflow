import type {
  BlackboardEntryDto,
  CampaignAgentRunDto,
  CampaignDetailDto,
} from '@/shared/api/campaignsApi';
import type { CampaignEvent } from './campaignWorkspace';

/** Blackboard kinds shown on the Board; `note` entries are agent run digests and stay in the activity feed. */
export const BOARD_KINDS: ReadonlySet<BlackboardEntryDto['kind']> = new Set(['hypothesis', 'probe_result', 'hint', 'human_hint', 'escalation']);

export const ENTRY_TITLES: Record<BlackboardEntryDto['kind'], string> = {
  note: 'Note',
  hypothesis: 'Hypothesis',
  probe_result: 'Probe result',
  hint: 'Hint',
  escalation: 'Escalation',
  human_hint: 'Engineer hint',
};

interface PendingEvent extends CampaignEvent {
  /** ISO timestamp the event is ordered by. */
  at: string;
  /** Tie-break inside one timestamp: starts before what happens during a run, ends last. */
  rank: number;
}

const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString();

/** The run of `agent` that was open at `at`, so an entry or candidate can be attributed to its session. */
export function runAt(runs: readonly CampaignAgentRunDto[], agent: string, at: string): CampaignAgentRunDto | undefined {
  const candidates = runs.filter((run) => run.agent === agent && run.startedAt <= at && (run.finishedAt === null || run.finishedAt >= at));
  return candidates.at(-1) ?? runs.filter((run) => run.agent === agent && run.startedAt <= at).at(-1);
}

export function buildCampaignRecordedEvents(detail: CampaignDetailDto) {
  const { agentRuns, entries, candidates, judgeSessions } = detail;
  const pending: PendingEvent[] = [];
  for (const run of agentRuns) {
    pending.push({
      id: `run-start:${run.id}`,
      at: run.startedAt,
      rank: 0,
      time: timeLabel(run.startedAt),
      actor: run.agent,
      title: `${run.agent} started`,
      detail: [run.playbookId && `playbook ${run.playbookId}`, run.modelId, run.effort && `effort ${run.effort}`].filter(Boolean).join(' · '),
      sessionId: run.id,
    });
    if (run.finishedAt !== null) {
      pending.push({
        id: `run-end:${run.id}`,
        at: run.finishedAt,
        rank: 2,
        time: timeLabel(run.finishedAt),
        actor: run.agent,
        title: `${run.agent} ${run.stopReason ?? 'finished'}`,
        detail: run.summary ?? `${run.steps} steps`,
        sessionId: run.id,
      });
    }
  }
  for (const entry of entries) {
    const session = runAt(agentRuns, entry.authorAgent, entry.createdAt);
    pending.push({
      id: `entry:${entry.id}`,
      at: entry.createdAt,
      rank: 1,
      time: timeLabel(entry.createdAt),
      actor: entry.authorAgent,
      title: ENTRY_TITLES[entry.kind],
      detail: entry.body,
      ...(session ? { sessionId: session.id } : {}),
      ...(BOARD_KINDS.has(entry.kind) ? { observationIds: [entry.id] } : {}),
    });
  }
  for (const candidate of candidates) {
    const session = runAt(agentRuns, candidate.submittedByAgent, candidate.submittedAt);
    pending.push({
      id: `candidate:${candidate.id}`,
      at: candidate.submittedAt,
      rank: 1,
      time: timeLabel(candidate.submittedAt),
      actor: candidate.submittedByAgent,
      title: `Candidate submitted: ${candidate.title}`,
      detail: `${candidate.vulnClass} · ${candidate.severity} · ${candidate.playbookId}`,
      candidateIds: [candidate.id],
      ...(session ? { sessionId: session.id } : {}),
    });
  }
  for (const [candidateId, sessions] of Object.entries(judgeSessions)) {
    for (const { session } of sessions) {
      if (session.finishedAt === null || session.verdict === null) continue;
      pending.push({
        id: `judge:${session.id}`,
        at: session.finishedAt,
        rank: 1,
        time: timeLabel(session.finishedAt),
        actor: 'arbiter-judge',
        title: `Judge ${session.purpose} verdict: ${session.verdict}${session.verdictDowngraded ? ' (downgraded)' : ''}`,
        detail: session.reasoning ?? '',
        candidateIds: [candidateId],
      });
    }
  }
  pending.sort((a, b) => a.at.localeCompare(b.at) || a.rank - b.rank || a.id.localeCompare(b.id));
  const events: CampaignEvent[] = pending.map((item) => ({
    id: item.id,
    time: item.time,
    actor: item.actor,
    title: item.title,
    detail: item.detail,
    ...(item.sessionId ? { sessionId: item.sessionId } : {}),
    ...(item.observationIds ? { observationIds: item.observationIds } : {}),
    ...(item.candidateIds ? { candidateIds: item.candidateIds } : {}),
  }));
  return { pending, events };
}
