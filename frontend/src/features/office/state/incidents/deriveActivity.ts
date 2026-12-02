import type { IncidentStreamEvent } from '@/shared/api/incidentsApi';
import type { IncidentActivityMeta, WorkerIncidentActivity, Activity } from './types';
import type { WorkerStatus, StageRoomId } from '../../model/types';
import {
  defaultAnchorForRoleInRoom,
  resolveRoleTitle,
  defaultStageRoomForRole,
  roleActivityKey,
} from './roles';
import { eventTimeMs, payloadString } from './eventValues';
import { applyIntakeActivity } from './intakeActivity';
import { applyAgentExecutionActivity } from './agentExecutionActivity';
import { applyRemediationActivity } from './remediationActivity';
import { applyPublishingActivity } from './publishingActivity';
import { applyProtectionActivity } from './protectionActivity';
import {
  PUBLISHER,
  CANARY_OWNER,
  FAILURE_VISIBLE_MS,
  ACTIVE_TTL_MS,
} from './constants';

/**
 * Derives per-role office status and target team room (`red`, `blue`, `arbiter`, `intel`)
 * from one incident's event stream.
 */
export function deriveIncidentActivity(
  events: readonly IncidentStreamEvent[],
  nowMs: number,
  meta?: IncidentActivityMeta,
): Record<string, WorkerIncidentActivity> {
  const active = new Map<string, Activity>();
  const outcomes = new Map<string, Activity>();
  let lastActiveRole: string | undefined;

  const setActive = (
    roleTitle: string,
    status: WorkerStatus,
    label: string,
    atMs: number,
    stageRoom: StageRoomId,
    preferredAnchorId?: string,
  ) => {
    if (status === 'working') {
      for (const [existingRole, existing] of active) {
        if (existingRole !== roleTitle && existing.status === 'working') {
          active.delete(existingRole);
        }
      }
    }
    const resolvedAnchor =
      preferredAnchorId ?? defaultAnchorForRoleInRoom(roleTitle, stageRoom);
    active.set(roleTitle, {
      status,
      label,
      stageRoom,
      ...(resolvedAnchor ? { preferredAnchorId: resolvedAnchor } : {}),
      atMs,
    });
    lastActiveRole = roleTitle;
  };

  const clearActive = (roleTitle?: string) => {
    if (!roleTitle) {
      active.clear();
      return;
    }
    active.delete(roleTitle);
  };

  const setOutcome = (
    roleTitle: string,
    status: WorkerStatus,
    label: string,
    atMs: number,
    stageRoom: StageRoomId,
    message?: string,
    preferredAnchorId?: string,
  ) => {
    const resolvedAnchor =
      preferredAnchorId ?? defaultAnchorForRoleInRoom(roleTitle, stageRoom);
    outcomes.set(roleTitle, {
      status,
      label,
      stageRoom,
      ...(resolvedAnchor ? { preferredAnchorId: resolvedAnchor } : {}),
      atMs,
      ...(message ? { message } : {}),
    });
    active.delete(roleTitle);
  };

  for (const event of events) {
    const payload = event.payload;
    const atMs = eventTimeMs(event);
    const roleTitle = resolveRoleTitle(payload);

    if (
      applyIntakeActivity(event, atMs, setActive, setOutcome, clearActive) ||
      applyAgentExecutionActivity(event, atMs, roleTitle, setActive, setOutcome, clearActive) ||
      applyRemediationActivity(event, atMs, setActive, setOutcome, clearActive) ||
      applyPublishingActivity(event, atMs, setActive, setOutcome, clearActive) ||
      applyProtectionActivity(event, atMs, setActive, setOutcome)
    ) continue;

    switch (event.eventType) {
      case 'INCIDENT_ESCALATED':
        setOutcome(
          PUBLISHER,
          'error',
          'Escalated for human intervention',
          atMs,
          'arbiter',
          undefined,
          'arbiter-vault-01',
        );
        break;
      case 'AUDIT_FAILED': {
        const reason = payloadString(payload, 'reason') ?? 'Step failed';
        const stage = payloadString(payload, 'stage');
        const owner = stage === 'publish' ? PUBLISHER : (lastActiveRole ?? 'Arbiter');
        const room: StageRoomId =
          stage === 'publish' ? 'arbiter' : defaultStageRoomForRole(owner);
        clearActive();
        setOutcome(
          owner,
          'error',
          stage === 'publish' ? 'Draft PR blocked' : 'Step failed',
          atMs,
          room,
          reason,
        );
        break;
      }
    }
  }

  if (meta?.incidentStatus === 'rolling_out' && !active.has(CANARY_OWNER)) {
    const updatedMs = meta.updatedAt ? Date.parse(meta.updatedAt) : nowMs;
    active.set(CANARY_OWNER, {
      status: 'working',
      label: 'Running staging canary',
      stageRoom: 'arbiter',
      atMs: Number.isFinite(updatedMs) ? updatedMs : nowMs,
    });
  }

  if (meta?.incidentStatus === 'awaiting_approval') {
    const existingGatekeeperOutcome = outcomes.get(PUBLISHER);
    if (existingGatekeeperOutcome?.status !== 'error') {
      const updatedMs = meta.updatedAt ? Date.parse(meta.updatedAt) : nowMs;
      active.set(PUBLISHER, {
        status: 'waiting',
        label: 'Awaiting human approval for Draft PR',
        stageRoom: 'arbiter',
        preferredAnchorId: 'arbiter-vault-01',
        atMs: Number.isFinite(updatedMs) ? updatedMs : nowMs,
      });
    }
  }

  const fresh = (atMs: number, ttl: number) => !Number.isFinite(atMs) || nowMs - atMs <= ttl;
  const attachMeta = (entry: WorkerIncidentActivity): WorkerIncidentActivity => ({
    ...entry,
    ...(meta?.incidentId ? { incidentId: meta.incidentId } : {}),
    ...(meta?.incidentTitle ? { incidentTitle: meta.incidentTitle } : {}),
    ...(meta?.targetId ? { targetId: meta.targetId } : {}),
  });

  const result: Record<string, WorkerIncidentActivity> = {};
  for (const [roleTitle, activity] of outcomes) {
    if (fresh(activity.atMs, FAILURE_VISIBLE_MS)) {
      result[roleActivityKey(roleTitle)] = attachMeta({
        status: activity.status,
        label: activity.label,
        ...(activity.stageRoom ? { stageRoom: activity.stageRoom } : {}),
        ...(activity.preferredAnchorId ? { preferredAnchorId: activity.preferredAnchorId } : {}),
        ...(activity.message ? { message: activity.message } : {}),
      });
    }
  }
  for (const [roleTitle, activity] of active) {
    if (fresh(activity.atMs, ACTIVE_TTL_MS)) {
      result[roleActivityKey(roleTitle)] = attachMeta({
        status: activity.status,
        label: activity.label,
        ...(activity.stageRoom ? { stageRoom: activity.stageRoom } : {}),
        ...(activity.preferredAnchorId ? { preferredAnchorId: activity.preferredAnchorId } : {}),
      });
    }
  }
  return result;
}
