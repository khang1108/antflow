import {
  ACTIVE_CAMPAIGN_STATUSES,
  type AgentCatalogEntryDto,
  type BlackboardEntryDto,
  type CampaignAgentRunDto,
  type CampaignDetailDto,
  type JudgeVerdictDto,
} from '@/shared/api/campaignsApi';
import type { CandidateRecord, CoverageRecord, ObservationRecord } from './campaignModels';
import type { CampaignEvent, CampaignRecord, CampaignSession } from './campaignWorkspace';

/** Synthetic root of the delegation tree: red-lead, orchestrator fallback hunters and judge runs hang off it. */
export const ORCHESTRATOR_SESSION_ID = 'campaign-orchestrator';

/** Blackboard kinds shown on the Board; `note` entries are agent run digests and stay in the activity feed. */
const BOARD_KINDS: ReadonlySet<BlackboardEntryDto['kind']> = new Set(['hypothesis', 'probe_result', 'hint', 'human_hint', 'escalation']);

const ENTRY_TITLES: Record<BlackboardEntryDto['kind'], string> = {
  note: 'Note',
  hypothesis: 'Hypothesis',
  probe_result: 'Probe result',
  hint: 'Hint',
  escalation: 'Escalation',
  human_hint: 'Engineer hint',
};

const VERDICT_STATE: Record<JudgeVerdictDto, CandidateRecord['updates'][number]['state']> = {
  confirmed: 'confirmed',
  not_confirmed: 'ruled_out',
  inconclusive: 'inconclusive',
  fixed: 'confirmed',
  not_fixed: 'ruled_out',
};

export interface AdapterContext {
  /** Agent definitions from `GET /security/agents`; `ownerWorker` names the owning core worker. */
  catalog?: readonly AgentCatalogEntryDto[];
  /** Worker id -> display role, used when the catalog has no entry for an agent. */
  workerRoles?: ReadonlyMap<string, string>;
}

interface PendingEvent extends CampaignEvent {
  /** ISO timestamp the event is ordered by. */
  at: string;
  /** Tie-break inside one timestamp: starts before what happens during a run, ends last. */
  rank: number;
}

const timeLabel = (iso: string) => new Date(iso).toLocaleTimeString();

/** The run of `agent` that was open at `at`, so an entry or candidate can be attributed to its session. */
function runAt(runs: readonly CampaignAgentRunDto[], agent: string, at: string): CampaignAgentRunDto | undefined {
  const candidates = runs.filter((run) => run.agent === agent && run.startedAt <= at && (run.finishedAt === null || run.finishedAt >= at));
  return candidates.at(-1) ?? runs.filter((run) => run.agent === agent && run.startedAt <= at).at(-1);
}

/**
 * Maps a real `GET /security/campaigns/:id` payload to the Swarm view's presentation record.
 * Every event is ordered by its recorded timestamp; the view's numeric times are positions in
 * that order, and each event keeps its real time for display. Nothing is invented: a field the
 * backend does not return is left out.
 */
export function adaptCampaignDetail(detail: CampaignDetailDto, context: AdapterContext = {}): CampaignRecord {
  const { campaign, agentRuns, entries, candidates, judgeSessions } = detail;
  const active = ACTIVE_CAMPAIGN_STATUSES.includes(campaign.status);
  const ownerOf = (run: CampaignAgentRunDto) =>
    context.catalog?.find((agent) => agent.name === run.agent)?.ownerWorker ?? context.workerRoles?.get(run.workerId) ?? run.workerId;
  const runIds = new Set(agentRuns.map((run) => run.id));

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
  const position = new Map(events.map((event, index) => [event.id, index]));
  const at = (eventId: string) => position.get(eventId) ?? 0;
  /** Position of the last event recorded at or before `iso` (0 when none). */
  const positionOf = (iso: string) => {
    let index = 0;
    pending.forEach((event, i) => {
      if (event.at <= iso) index = i;
    });
    return index;
  };

  const sessions: CampaignSession[] = [
    {
      id: ORCHESTRATOR_SESSION_ID,
      role: 'Campaign orchestrator',
      owner: 'Campaign runner',
      task: 'Runs red-lead, fallback hunters for uncovered playbooks, and judge sessions',
      startedAt: 0,
      ...(active ? {} : { finishedAt: Math.max(0, events.length - 1), outcome: campaign.status }),
    },
    ...agentRuns.map((run): CampaignSession => ({
      id: run.id,
      role: run.agent,
      owner: ownerOf(run),
      ownerWorkerId: run.workerId,
      parentId: run.parentRunId && runIds.has(run.parentRunId) ? run.parentRunId : ORCHESTRATOR_SESSION_ID,
      task: run.playbookId ? `Playbook ${run.playbookId}` : run.agent === 'arbiter-judge' ? 'Judge session' : (run.summary ?? 'Agent run'),
      startedAt: at(`run-start:${run.id}`),
      ...(run.finishedAt !== null ? { finishedAt: at(`run-end:${run.id}`), outcome: run.stopReason ?? 'finished' } : {}),
    })),
  ];

  const observations: ObservationRecord[] = entries
    .filter((entry) => BOARD_KINDS.has(entry.kind))
    .map((entry) => ({
      id: entry.id,
      publishedAt: at(`entry:${entry.id}`),
      publisherSessionId: runAt(agentRuns, entry.authorAgent, entry.createdAt)?.id ?? ORCHESTRATOR_SESSION_ID,
      summary: `${ENTRY_TITLES[entry.kind]} · ${entry.authorAgent}: ${entry.body}`,
      evidenceIds: [],
      consumers: [],
    }));

  const candidateRecords: CandidateRecord[] = candidates.map((candidate) => {
    const discoveredAt = at(`candidate:${candidate.id}`);
    const judged = (judgeSessions[candidate.id] ?? []).filter(({ session }) => session.purpose === 'candidate');
    const verdicts = judged
      .filter(({ session }) => session.finishedAt !== null && session.verdict !== null)
      .map(({ session }) => ({
        recordedAt: at(`judge:${session.id}`),
        state: VERDICT_STATE[session.verdict!],
        summary: `arbiter-judge: ${session.verdict}${session.verdictDowngraded ? ' (downgraded: citations did not support it)' : ''}`,
      }));
    const rejectedWithoutJudge = verdicts.length === 0 && candidate.rejectionReason
      ? [{ recordedAt: discoveredAt, state: 'ruled_out' as const, summary: candidate.rejectionReason }]
      : [];
    return {
      id: candidate.id,
      title: candidate.title,
      vulnerabilityClass: candidate.vulnClass,
      discoveredAt,
      playbookIds: [candidate.playbookId],
      taskIds: [],
      sessionIds: [runAt(agentRuns, candidate.submittedByAgent, candidate.submittedAt)?.id].filter((id): id is string => Boolean(id)),
      attemptIds: [],
      judgeSessionIds: judged.map(({ session }) => session.id),
      updates: [
        { recordedAt: discoveredAt, state: 'awaiting_judge', summary: `Submitted by ${candidate.submittedByAgent}` },
        ...rejectedWithoutJudge,
        ...verdicts,
      ],
    };
  });

  const coverage: CoverageRecord[] = campaign.playbookRuns.map((run) => ({
    id: run.playbookId,
    version: `v${run.playbookVersion}`,
    recordedAt: 0,
    applicability: 'applicable',
    reason: `${run.cellsRun}/${run.cellsGenerated} cells evidenced`,
    results: [
      ...(run.startedAt ? [{ recordedAt: positionOf(run.startedAt), result: 'incomplete' as const, reason: 'Running', evidenceIds: [] }] : []),
      ...(run.status === 'done' && run.completedAt
        ? [{ recordedAt: positionOf(run.completedAt), result: 'passed' as const, reason: 'Every cell carries an evidenced result', evidenceIds: [] }]
        : []),
    ],
  }));

  const members = campaign.members.length > 0 ? campaign.members.map((member) => member.displayName).join(' + ') : campaign.targetId;
  return {
    id: campaign.id,
    title: `${campaign.kind} campaign`,
    target: members,
    source: campaign.kind === 'advisory' ? 'Advisory' : campaign.kind === 'runtime' ? 'Runtime' : 'Audit',
    status: active ? 'Running' : campaign.status === 'failed' ? 'Failed' : campaign.status === 'cancelled' ? 'Cancelled' : 'Completed',
    outcome: campaign.status,
    sessions,
    events,
    coverage,
    observations,
    candidates: candidateRecords,
    tasks: [],
    attempts: [],
    evidence: [],
  };
}
