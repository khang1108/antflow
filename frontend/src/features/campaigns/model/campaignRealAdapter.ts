import type { CampaignDetailRead } from './campaignReadModel';
import type { CampaignEvent, CampaignRecord, CampaignSession } from './campaignWorkspace';

interface RawAgentRun {
  id?: string;
  agent?: string;
  status?: string;
  startedAt?: string;
  finishedAt?: string | null;
}

function toRecordStatus(status: CampaignDetailRead['campaign']['status']): CampaignRecord['status'] {
  if (status === 'failed') return 'Failed';
  if (status === 'cancelled') return 'Cancelled';
  if (status === 'planning' || status === 'running' || status === 'awaiting_confirmation') return 'Running';
  return 'Completed';
}

function toRecordSource(kind: CampaignDetailRead['campaign']['kind']): CampaignRecord['source'] {
  if (kind === 'advisory') return 'Advisory';
  if (kind === 'runtime') return 'Runtime';
  return 'Audit';
}

/**
 * Pure adapter mapping a real `GET /security/campaigns/:id` detail payload
 * into the read-only swarm/replay `CampaignRecord` presentation model.
 */
export function adaptCampaignDetailToWorkspace(detail: CampaignDetailRead, targetLabel?: string): CampaignRecord {
  const { campaign, entries, candidates } = detail;
  const rawRuns = Array.isArray(detail.agentRuns) ? (detail.agentRuns as RawAgentRun[]) : [];

  const rootRun = rawRuns.find((r) => r.agent === 'red-lead');
  const rootId = rootRun?.id ?? 'red-lead';

  const sessions: CampaignSession[] = rawRuns.map((run, index) => {
    const id = run.id ?? `${run.agent ?? 'agent'}-${index}`;
    const isLead = run.agent === 'red-lead';
    return {
      id,
      role: run.agent ?? 'agent',
      owner: isLead ? 'Red Team Lead' : 'Red Team Operator',
      parentId: isLead ? undefined : rootId,
      task: `${run.agent ?? 'agent'} (${run.status ?? 'recorded'})`,
      startedAt: index,
      finishedAt: run.finishedAt ? index + 1 : undefined,
    };
  });

  const events: CampaignEvent[] = entries.map((entry) => ({
    id: entry.id,
    time: entry.createdAt,
    actor: entry.authorAgent,
    title: entry.kind.replace(/_/g, ' '),
    detail: entry.body,
  }));

  return {
    id: campaign.id,
    title: `${toRecordSource(campaign.kind)} · ${campaign.id}`,
    target: targetLabel ?? campaign.targetId,
    source: toRecordSource(campaign.kind),
    status: toRecordStatus(campaign.status),
    outcome: `${candidates.length} candidate(s) · ${campaign.status}`,
    tier: 'T1',
    sessions,
    events,
  };
}
