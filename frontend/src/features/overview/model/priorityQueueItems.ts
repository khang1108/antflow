import type { TelemetryDashboardResponse } from '@/shared/api/telemetryApi';
import type { AppRoute } from '@/store/useAppStore';
import { formatCountdown, formatRelativeTime } from '../telemetryFormatters';

export type QueueTone = 'critical' | 'pending' | 'active' | 'review';

export interface PriorityQueueItem {
  id: string;
  title: string;
  subtitle: string;
  tone: QueueTone;
  badgeLabel: string;
  incidentId?: string;
  targetRoute: AppRoute;
}

export function buildPriorityQueueItems(dashboard: TelemetryDashboardResponse | null, nowMs: number): PriorityQueueItem[] {
  const list: PriorityQueueItem[] = [];
  const alerts = dashboard?.alerts;

  // 1. Escalated / failed recent operations (Critical)
  const escalatedOps = (dashboard?.recentOperations ?? []).filter(
    (op) => op.status === 'escalated' || op.status === 'failed',
  );
  let hasEscalatedIncident = false;
  for (const op of escalatedOps) {
    if (op.status === 'escalated') hasEscalatedIncident = true;
    list.push({
      id: `esc-${op.id}`,
      title: op.title,
      subtitle: `${op.targetId} · ${formatRelativeTime(op.updatedAt, nowMs)}`,
      tone: 'critical',
      badgeLabel: 'Critical',
      incidentId: op.id,
      targetRoute: 'incident-command',
    });
  }
  if (alerts && alerts.escalatedIncidentsCount > 0 && !hasEscalatedIncident) {
    list.push({
      id: 'alert-escalated',
      title: `${alerts.escalatedIncidentsCount} escalated incident(s)`,
      subtitle: 'Requires manual security review',
      tone: 'critical',
      badgeLabel: 'Critical',
      targetRoute: 'incidents',
    });
  }

  // 2. Pending or expiring containment shields
  let hasPendingContainmentItem = false;
  for (const shield of dashboard?.activeDefenses.containmentShields ?? []) {
    const countdown = formatCountdown(shield.expiresAt, nowMs);
    const isPending = shield.status === 'pending_approval';
    const isExpiring = countdown.expired || countdown.tone === 'amber';
    if (isPending || isExpiring) {
      if (isPending) hasPendingContainmentItem = true;
      list.push({
        id: `shield-${shield.id}`,
        title: shield.ruleSummary,
        subtitle: `${shield.targetId} · ${countdown.label}`,
        tone: isPending ? 'review' : 'critical',
        badgeLabel: isPending ? 'Review' : 'Critical',
        incidentId: shield.incidentId,
        targetRoute: 'incident-command',
      });
    }
  }
  if (alerts && alerts.pendingContainmentCount > 0 && !hasPendingContainmentItem) {
    list.push({
      id: 'alert-containment',
      title: `${alerts.pendingContainmentCount} containment rule(s) pending`,
      subtitle: 'Shield Gateway arming gate',
      tone: 'review',
      badgeLabel: 'Review',
      targetRoute: 'approvals',
    });
  }

  // 3. Real pending Draft PR approvals from telemetry backend
  const backendPendingApprovals = dashboard?.activeDefenses.pendingApprovals ?? [];
  for (const apr of backendPendingApprovals) {
    const countdown = formatCountdown(apr.expiresAt, nowMs);
    const title = apr.findingId
      ? `Draft PR approval (${apr.findingId})`
      : apr.targetId
        ? `Draft PR approval (${apr.targetId})`
        : 'Pending Draft PR approval';
    const subtitle =
      apr.githubRepo && apr.branchName
        ? `${apr.githubRepo} · ${apr.branchName}`
        : `${apr.targetId ?? apr.githubRepo ?? apr.branchName ?? 'PR sign-off'} · ${countdown.label}`;
    list.push({
      id: `pending-apr-${apr.id}`,
      title,
      subtitle,
      tone: 'pending',
      badgeLabel: 'Pending',
      targetRoute: 'approvals',
    });
  }
  if (alerts && alerts.pendingApprovalsCount > 0 && backendPendingApprovals.length === 0) {
    list.push({
      id: 'alert-approvals',
      title: `${alerts.pendingApprovalsCount} pending PR approval(s)`,
      subtitle: 'Human sign-off required',
      tone: 'pending',
      badgeLabel: 'Pending',
      targetRoute: 'approvals',
    });
  }

  // 4. Active or rolled-back canary rollouts
  let hasActiveRolloutItem = false;
  for (const rollout of dashboard?.activeDefenses.recentRollouts ?? []) {
    if (rollout.status === 'starting' || rollout.status === 'canary') {
      hasActiveRolloutItem = true;
      list.push({
        id: `rollout-${rollout.id}`,
        title: `Canary rollout ${rollout.findingId}`,
        subtitle: `${rollout.targetId} · ${rollout.currentWeightPct !== null ? `${rollout.currentWeightPct}% traffic` : 'starting'
          }`,
        tone: 'active',
        badgeLabel: 'Active',
        incidentId: rollout.incidentId,
        targetRoute: 'incident-command',
      });
    } else if (rollout.status === 'rolled_back') {
      list.push({
        id: `rollout-rb-${rollout.id}`,
        title: `Canary rolled back (${rollout.findingId})`,
        subtitle: `${rollout.targetId} · ${formatRelativeTime(rollout.startedAt, nowMs)}`,
        tone: 'critical',
        badgeLabel: 'Critical',
        incidentId: rollout.incidentId,
        targetRoute: 'incident-command',
      });
    }
  }
  if (alerts && alerts.activeRolloutsCount > 0 && !hasActiveRolloutItem) {
    list.push({
      id: 'alert-rollouts',
      title: `${alerts.activeRolloutsCount} active canary rollout(s)`,
      subtitle: 'Staging traffic split',
      tone: 'active',
      badgeLabel: 'Active',
      targetRoute: 'incidents',
    });
  }

  // 5. Active healthy containment shields (if room remains)
  for (const shield of dashboard?.activeDefenses.containmentShields ?? []) {
    const countdown = formatCountdown(shield.expiresAt, nowMs);
    if (shield.status === 'active' && !countdown.expired && countdown.tone === 'emerald') {
      list.push({
        id: `shield-active-${shield.id}`,
        title: shield.ruleSummary,
        subtitle: `${shield.targetId} · ${countdown.label}`,
        tone: 'active',
        badgeLabel: 'Active',
        incidentId: shield.incidentId,
        targetRoute: 'incident-command',
      });
    }
  }

  return list.slice(0, 6);
}
