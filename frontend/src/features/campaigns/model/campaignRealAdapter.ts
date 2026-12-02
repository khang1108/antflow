import {
  ACTIVE_CAMPAIGN_STATUSES,
  AGENT_TEAM_LABELS,
  type AgentCatalogEntryDto,
  type CampaignAgentRunDto,
  type CampaignDetailDto,
  type JudgeVerdictDto
} from '@/shared/api/campaignsApi';
import type { CandidateRecord, CoverageRecord, ObservationRecord } from './campaignModels';
import { BOARD_KINDS, buildCampaignRecordedEvents, ENTRY_TITLES, runAt } from './campaignRecordedEvents';
import type { CampaignRecord, CampaignSession } from './campaignWorkspace';

/** Synthetic root of the delegation tree: red-lead, orchestrator fallback hunters and judge runs hang off it. */
export const ORCHESTRATOR_SESSION_ID = 'campaign-orchestrator';

const VERDICT_STATE: Record<JudgeVerdictDto, CandidateRecord['updates'][number]['state']> = {
  confirmed: 'confirmed',
  not_confirmed: 'ruled_out',
  inconclusive: 'inconclusive',
  fixed: 'confirmed',
  not_fixed: 'ruled_out',
};

export interface AdapterContext {
  /** Agent definitions from `GET /security/agents`; `team` names the owning team. */
  catalog?: readonly AgentCatalogEntryDto[];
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
  const teamOf = (run: CampaignAgentRunDto) =>
    context.catalog?.find((agent) => agent.name === run.agent)?.team ?? run.team;
  const ownerOf = (run: CampaignAgentRunDto) => {
    const team = teamOf(run);
    return AGENT_TEAM_LABELS[team] ?? team;
  };
  const runIds = new Set(agentRuns.map((run) => run.id));

  const { pending, events } = buildCampaignRecordedEvents(detail);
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
      team: teamOf(run),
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
