import { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2 } from 'lucide-react';
import type { ApprovalRequest } from '@domain/index';
import type { FindingApprovalDto } from '@/shared/api/securityApi';
import type { TelemetryDashboardResponse } from '@/shared/api/telemetryApi';
import type { AppRoute } from '@/store/useWorkforceStore';
import { formatCountdown, formatRelativeTime } from './telemetryFormatters';

interface PriorityActionQueueProps {
  dashboard: TelemetryDashboardResponse | null;
  pendingApprovals: ApprovalRequest[];
  pendingFindingApprovals: FindingApprovalDto[];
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
  critical: 'border-zinc-800 bg-[#17171b] text-rose-400',
  pending: 'border-zinc-800 bg-[#17171b] text-zinc-300',
  active: 'border-zinc-800 bg-[#17171b] text-emerald-400',
  review: 'border-zinc-800 bg-[#17171b] text-amber-400',
};

export function PriorityActionQueue({
  dashboard,
  pendingApprovals,
  pendingFindingApprovals,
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

    // 1. Escalated recent operations (Critical)
    const escalatedOps = (dashboard?.recentOperations ?? []).filter(
      (op) => op.status === 'escalated' || op.status === 'failed',
    );
    for (const op of escalatedOps) {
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

    // 2. Pending or expiring containment shields
    for (const shield of dashboard?.activeDefenses.containmentShields ?? []) {
      const countdown = formatCountdown(shield.expiresAt, nowMs);
      const isPending = shield.status === 'pending_approval';
      const isExpiring = countdown.expired || countdown.tone === 'amber';
      if (isPending || isExpiring) {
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

    // 3. Pending Draft PR finding approvals
    for (const apr of pendingFindingApprovals) {
      list.push({
        id: `finding-apr-${apr.id}`,
        title: apr.findingTitle,
        subtitle: `${apr.findingId} · ${apr.branchName}`,
        tone: 'pending',
        badgeLabel: 'Pending',
        targetRoute: 'approvals',
      });
    }

    // 4. Pending worker governance approvals
    for (const a of pendingApprovals) {
      list.push({
        id: `worker-apr-${a.id}`,
        title: a.title,
        subtitle: `${a.resourceScope.join(', ') || 'worktree'} · ${formatRelativeTime(a.requestedAt, nowMs)}`,
        tone: 'pending',
        badgeLabel: 'Pending',
        targetRoute: 'approvals',
      });
    }

    // 5. Active or rolled-back canary rollouts
    for (const rollout of dashboard?.activeDefenses.recentRollouts ?? []) {
      if (rollout.status === 'starting' || rollout.status === 'canary') {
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

    // 6. Active healthy containment shields (if room remains)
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

    // 7. Backend alert fallback summary if counts > 0 and list is empty
    const alerts = dashboard?.alerts;
    if (alerts && list.length === 0) {
      if (alerts.escalatedIncidentsCount > 0) {
        list.push({
          id: 'alert-escalated',
          title: `${alerts.escalatedIncidentsCount} escalated incident(s)`,
          subtitle: 'Requires manual security review',
          tone: 'critical',
          badgeLabel: 'Critical',
          targetRoute: 'incidents',
        });
      }
      if (alerts.pendingApprovalsCount > 0) {
        list.push({
          id: 'alert-approvals',
          title: `${alerts.pendingApprovalsCount} pending PR approval(s)`,
          subtitle: 'Human sign-off required',
          tone: 'pending',
          badgeLabel: 'Pending',
          targetRoute: 'approvals',
        });
      }
      if (alerts.pendingContainmentCount > 0) {
        list.push({
          id: 'alert-containment',
          title: `${alerts.pendingContainmentCount} containment rule(s) pending`,
          subtitle: 'Shield Gateway arming gate',
          tone: 'review',
          badgeLabel: 'Review',
          targetRoute: 'approvals',
        });
      }
      if (alerts.activeRolloutsCount > 0) {
        list.push({
          id: 'alert-rollouts',
          title: `${alerts.activeRolloutsCount} active canary rollout(s)`,
          subtitle: 'Staging traffic split',
          tone: 'active',
          badgeLabel: 'Active',
          targetRoute: 'incidents',
        });
      }
    }

    return list.slice(0, 6);
  }, [dashboard, nowMs, pendingApprovals, pendingFindingApprovals]);

  return (
    <section className="flex flex-col rounded-xl border border-zinc-800 bg-[#111114] p-5 transition-colors hover:border-zinc-700">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
          Priority Action Queue
        </h2>
        <button
          type="button"
          onClick={() => onNavigate('approvals')}
          className="inline-flex items-center gap-1 text-xs font-medium text-zinc-400 transition-colors hover:text-zinc-100"
        >
          View all <ArrowRight className="h-3 w-3" />
        </button>
      </div>

      {items.length === 0 ? (
        <div className="flex flex-1 flex-col items-center justify-center rounded-xl border border-dashed border-zinc-800 bg-[#09090b] px-5 py-8 text-center">
          <CheckCircle2 className="mb-2 h-6 w-6 text-emerald-400/80" />
          <p className="text-xs font-medium text-zinc-200">All clear</p>
          <p className="mt-1 text-[0.72rem] text-zinc-400">
            No pending approvals, expiring shields, or escalated incidents.
          </p>
        </div>
      ) : (
        <div className="flex-1 divide-y divide-zinc-800/80">
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() =>
                item.incidentId ? onOpenIncident(item.incidentId) : onNavigate(item.targetRoute)
              }
              className="group flex w-full items-center justify-between gap-3 rounded-lg px-2 py-3 text-left transition-colors first:pt-2 last:pb-2 hover:bg-[#17171b]/70"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span
                  aria-hidden="true"
                  className="h-4.5 w-4.5 shrink-0 rounded-full border border-zinc-700 transition-colors group-hover:border-zinc-500"
                />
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
                className={`shrink-0 rounded-md border px-2 py-0.5 text-[0.68rem] font-semibold ${PILL_CLASS[item.tone]}`}
              >
                {item.badgeLabel}
              </span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
