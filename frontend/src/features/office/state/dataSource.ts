import {
  AGENT_TEAM_LABELS,
  type AgentTeamDto,
  type CampaignAgentRunDto,
} from '@/shared/api/campaignsApi';
import { CHARACTER_VISUAL_PRESETS } from '../model/tokens';
import type {
  OfficeActivityEntry,
  OfficeWorker,
  StageRoomId,
} from '../model/types';
import { CAMPUS_ANCHORS } from '../simulation/campusLayout';
import {
  defaultStageRoomForRole,
  type WorkerIncidentActivity,
} from './incidentActivity';

export interface LiveCampaignRun {
  campaignId: string;
  targetId: string;
  run: CampaignAgentRunDto;
}

const VALID_TEAMS: ReadonlySet<string> = new Set<StageRoomId>(['red', 'blue', 'arbiter', 'intel']);
const ACTIVE_STATUSES: ReadonlySet<OfficeWorker['status']> = new Set([
  'working',
  'collaborating',
  'meeting',
  'waiting',
  'error',
]);

function anchorsForTeam(team: StageRoomId) {
  return CAMPUS_ANCHORS.filter((a) => a.zoneId === team && a.interactionType !== 'desk');
}

function characterIdFor(seed: string): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  const preset = CHARACTER_VISUAL_PRESETS[hash % CHARACTER_VISUAL_PRESETS.length];
  return preset?.characterId ?? 'office-char-01';
}

function initialsFrom(name: string): string {
  const parts = name.split(/[\s-]+/).filter(Boolean);
  if (parts.length === 0) return 'AI';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
}

/**
 * Builds the 3D office occupants purely from live open campaign agent runs and active
 * incident activities. Returns `[]` (empty desks) whenever no work is running.
 */
export function buildOfficeAgentsFromOpenRuns(input: {
  openCampaignRuns: readonly LiveCampaignRun[];
  activityByRole: Readonly<Record<string, WorkerIncidentActivity>>;
  recentEventsByRole: Readonly<Record<string, OfficeActivityEntry[]>>;
}): OfficeWorker[] {
  const workers: OfficeWorker[] = [];
  const teamCounts = new Map<StageRoomId, number>();

  const claimAnchor = (team: StageRoomId): string => {
    const idx = teamCounts.get(team) ?? 0;
    teamCounts.set(team, idx + 1);
    const pool = anchorsForTeam(team);
    return pool[idx % Math.max(1, pool.length)]?.id ?? 'red-console-01';
  };

  const occupiedTeamsFromRuns = new Set<StageRoomId>();
  for (const item of input.openCampaignRuns) {
    if (item.run.finishedAt !== null) continue;
    const team: StageRoomId = VALID_TEAMS.has(item.run.team) ? (item.run.team as StageRoomId) : 'red';
    occupiedTeamsFromRuns.add(team);
    const anchorId = claimAnchor(team);
    const teamLabel = AGENT_TEAM_LABELS[team as AgentTeamDto] ?? team;
    workers.push({
      workerId: item.run.id,
      displayName: item.run.agent,
      role: teamLabel,
      modelLabel: item.run.modelId || 'Org default model',
      department: teamLabel,
      characterId: characterIdFor(item.run.agent),
      deskAnchorId: anchorId,
      seatAnchorId: anchorId,
      stageRoom: team,
      preferredAnchorId: anchorId,
      assignedTargetId: item.targetId,
      deploymentMode: 'field',
      isHoloRelay: false,
      status: 'working',
      initials: initialsFrom(item.run.agent),
      activeTaskId: item.campaignId,
      activeTaskTitle: item.run.playbookId ? `Playbook ${item.run.playbookId}` : 'Red-team campaign',
      activityLabel: item.run.summary ?? (item.run.playbookId ? `Running ${item.run.playbookId}` : 'Executing task'),
      lastUpdatedAt: item.run.startedAt,
      recentEvents: [],
    });
  }

  for (const [roleKey, activity] of Object.entries(input.activityByRole)) {
    if (!ACTIVE_STATUSES.has(activity.status)) continue;
    const roleTitle = roleKey.startsWith('role:') ? roleKey.slice(5) : roleKey;
    const team: StageRoomId = activity.stageRoom ?? defaultStageRoomForRole(roleTitle);
    // Avoid spawning a duplicate synthetic worker in the same team when live campaign runs are already shown there.
    if (team === 'red' && occupiedTeamsFromRuns.has('red') && activity.status === 'working') {
      continue;
    }
    const anchorId = activity.preferredAnchorId ?? claimAnchor(team);
    const teamLabel = AGENT_TEAM_LABELS[team as AgentTeamDto] ?? team;
    workers.push({
      workerId: roleKey,
      displayName: roleTitle,
      role: teamLabel,
      modelLabel: 'Configured model',
      department: teamLabel,
      characterId: characterIdFor(roleTitle),
      deskAnchorId: anchorId,
      seatAnchorId: anchorId,
      stageRoom: team,
      preferredAnchorId: anchorId,
      ...(activity.targetId ? { assignedTargetId: activity.targetId } : {}),
      deploymentMode: 'field',
      isHoloRelay: false,
      status: activity.status,
      initials: initialsFrom(roleTitle),
      ...(activity.incidentId ? { activeTaskId: activity.incidentId } : {}),
      ...(activity.incidentTitle ? { activeTaskTitle: activity.incidentTitle } : {}),
      activityLabel: activity.label,
      ...(activity.message ? { errorMessage: activity.message } : {}),
      lastUpdatedAt: activity.updatedAt ?? new Date().toISOString(),
      recentEvents: input.recentEventsByRole[roleKey] ?? [],
    });
  }

  return workers;
}
