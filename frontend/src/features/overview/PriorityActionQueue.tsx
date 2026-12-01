import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import type { TelemetryDashboardResponse } from '@/shared/api/telemetryApi';
import type { AppRoute } from '@/store/useWorkforceStore';
import { InsightCard } from '@/shared/ui/IslandCard';
import { formatCountdown, formatRelativeTime } from './telemetryFormatters';

interface PriorityActionQueueProps {
  dashboard: TelemetryDashboardResponse | null;
  onNavigate: (route: AppRoute) => void;
  onOpenIncident: (incidentId: string) => void;
}

type QueueTone = 'critical' | 'pending' | 'active' | 'review';

interface PriorityQueueItem {
  id: string;
  title: string;
  subtitle: string;
  tone: QueueTone;
  badgeLabel: string;
  incidentId?: string;
  targetRoute: AppRoute;
}

const DOT_CLASS: Record<QueueTone, string> = {
  critical: 'bg-rose-400',
  pending: 'bg-zinc-300',
  active: 'bg-emerald-400',
  review: 'bg-amber-400',
};

const PILL_CLASS: Record<QueueTone, string> = {
  critical: 'border-rose-400/25 bg-rose-400/10 text-rose-300',
  pending: 'border-zinc-700/70 bg-zinc-800/70 text-zinc-200',
  active: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300',
  review: 'border-amber-400/25 bg-amber-400/10 text-amber-300',
};

export function PriorityActionQueue({
  dashboard,
  onNavigate,
  onOpenIncident,
}: PriorityActionQueueProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const items = useMemo<PriorityQueueItem[]>(() => {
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
          subtitle: `${rollout.targetId} · ${
            rollout.currentWeightPct !== null ? `${rollout.currentWeightPct}% traffic` : 'starting'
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
  }, [dashboard, nowMs]);

  const criticalOrPendingCount = items.filter(
    (item) => item.tone === 'critical' || item.tone === 'review' || item.tone === 'pending',
  ).length;

  return (
    <section className="af-island af-island-hover flex flex-col justify-between gap-4 p-5">
      <div>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
            Priority Action Queue
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('approvals')}
            className="inline-flex items-center gap-1 rounded-full border border-[var(--border-input)] bg-[#18181f] px-3 py-1 text-xs font-medium text-zinc-300 transition-colors hover:border-zinc-600 hover:text-zinc-100"
          >
            View all <ArrowRight className="h-3 w-3" />
          </button>
        </div>

        {items.length === 0 ? (
          <div className="af-subcard flex flex-1 flex-col items-center justify-center border-dashed px-5 py-8 text-center">
            <CheckCircle2 className="mb-2 h-6 w-6 text-emerald-400/80" />
            <p className="text-xs font-medium text-zinc-200">All clear</p>
            <p className="mt-1 text-[0.72rem] text-zinc-400">
              No pending approvals, expiring shields, or escalated incidents.
            </p>
          </div>
        ) : (
          <div className="flex-1 divide-y divide-dashed divide-[var(--border-subtle-strong)]">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() =>
                  item.incidentId ? onOpenIncident(item.incidentId) : onNavigate(item.targetRoute)
                }
                className="af-row-capsule group flex w-full items-center justify-between gap-3 px-2.5 py-2.5 text-left"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-full ${DOT_CLASS[item.tone]}`}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-zinc-100 group-hover:text-white">
                      {item.title}
                    </div>
                    <div className="mt-0.5 truncate font-mono text-[0.7rem] text-zinc-400">
                      {item.subtitle}
                    </div>
                  </div>
                </div>

                <span
                  className={`shrink-0 rounded-full border px-2.5 py-0.5 text-[0.74rem] font-semibold ${PILL_CLASS[item.tone]}`}
                >
                  {item.badgeLabel}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      <InsightCard
        tone={!dashboard ? 'neutral' : criticalOrPendingCount > 0 ? 'amber' : 'emerald'}
        icon={<ShieldCheck className="h-3.5 w-3.5" />}
        title="Defense Status"
      >
        {!dashboard
          ? 'Awaiting telemetry.'
          : criticalOrPendingCount > 0
            ? `${criticalOrPendingCount} ${criticalOrPendingCount === 1 ? 'item needs' : 'items need'} review.`
            : 'No pending reviews.'}
      </InsightCard>
    </section>
  );
}
