import { useEffect, useState } from 'react';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import type { ApprovalRequest, DigitalWorker } from '@domain/index';
import type { FindingApprovalDto } from '@/shared/api/securityApi';
import type { TelemetryDashboardResponse } from '@/shared/api/telemetryApi';
import type { AppRoute } from '@/store/useWorkforceStore';
import { Avatar } from '@/shared/ui/Avatar';
import { Button } from '@/shared/ui/Button';
import { StatusPill } from '@/shared/ui/StatusPill';
import { PipelineFunnelPanel } from './PipelineFunnelPanel';
import { formatCountdown } from './telemetryFormatters';

interface CommandOverviewTabProps {
  dashboard: TelemetryDashboardResponse | null;
  workers: DigitalWorker[];
  pendingApprovals: ApprovalRequest[];
  pendingFindingApprovals: FindingApprovalDto[];
  onNavigate: (route: AppRoute) => void;
  onOpenIncident: (incidentId: string) => void;
  onSelectWorker: (workerId: string) => void;
}

export function CommandOverviewTab({
  dashboard,
  workers,
  pendingApprovals,
  pendingFindingApprovals,
  onNavigate,
  onOpenIncident,
  onSelectWorker,
}: CommandOverviewTabProps) {
  const [nowMs, setNowMs] = useState(Date.now);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const shields = dashboard?.activeDefenses.containmentShields ?? [];
  const totalStorePending = pendingApprovals.length + pendingFindingApprovals.length;
  const backendPendingTotal =
    (dashboard?.alerts.pendingApprovalsCount ?? 0) +
    (dashboard?.alerts.pendingContainmentCount ?? 0);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.3fr_1fr]">
        <PipelineFunnelPanel
          funnel={dashboard?.pipelineFunnel ?? null}
          onNavigate={onNavigate}
        />

        {/* Active Containment Shields */}
        <section className="flex flex-col rounded-lg border border-zinc-800 bg-[#111114]">
          <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 px-4 py-3">
            <div>
              <h2 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
                Active Containment Shields
              </h2>
              <p className="text-[0.75rem] text-zinc-500">
                Human-approved L1 gateway blocks with automatic TTL expiry
              </p>
            </div>
            <span className="font-mono text-xs text-zinc-400 tabular-nums">{shields.length}</span>
          </div>

          <div className="flex-1 divide-y divide-zinc-800/70">
            {shields.length === 0 ? (
              <div className="px-4 py-10 text-center text-xs text-zinc-500">
                No active or pending containment shields in this scope.
              </div>
            ) : (
              shields.map((shield) => {
                const countdown = formatCountdown(shield.expiresAt, nowMs);
                const countdownClass =
                  countdown.tone === 'rose'
                    ? 'text-rose-400'
                    : countdown.tone === 'amber'
                      ? 'text-amber-400'
                      : 'text-emerald-400';
                return (
                  <div
                    key={shield.id}
                    className="flex items-start justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-medium text-zinc-200">
                          {shield.targetId}
                        </span>
                        <StatusPill status={shield.status} subtle />
                      </div>
                      <p className="truncate text-xs text-zinc-400" title={shield.ruleSummary}>
                        {shield.ruleSummary}
                      </p>
                      <div className={`text-[0.75rem] font-medium tabular-nums ${countdownClass}`}>
                        {countdown.label}
                      </div>
                    </div>
                    <Button
                      variant="secondary"
                      size="xs"
                      onClick={() => onOpenIncident(shield.incidentId)}
                    >
                      Command
                    </Button>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Bottom 2-column: Pending Approvals Inbox + Compact Response Team */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1.3fr_1fr]">
        <section className="flex flex-col rounded-lg border border-zinc-800 bg-[#111114]">
          <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-semibold text-zinc-100">Pending approvals</h2>
              {Math.max(totalStorePending, backendPendingTotal) > 0 && (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[0.6875rem] font-medium text-amber-400 tabular-nums">
                  {Math.max(totalStorePending, backendPendingTotal)}
                </span>
              )}
            </div>
            <Button variant="ghost" size="xs" onClick={() => onNavigate('approvals')}>
              Inbox <ArrowRight className="h-3 w-3" />
            </Button>
          </div>

          <div className="flex-1 divide-y divide-zinc-800/70">
            {totalStorePending === 0 && backendPendingTotal === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-zinc-500">
                All clear — no pending human decisions.
              </div>
            ) : totalStorePending === 0 ? (
              <div className="flex items-center justify-between gap-3 px-4 py-6">
                <div className="min-w-0 text-xs text-zinc-400">
                  {dashboard?.alerts.pendingApprovalsCount ?? 0} PR approval(s) and{' '}
                  {dashboard?.alerts.pendingContainmentCount ?? 0} containment request(s) awaiting
                  review.
                </div>
                <Button variant="secondary" size="xs" onClick={() => onNavigate('approvals')}>
                  Open Inbox
                </Button>
              </div>
            ) : (
              <>
                {pendingFindingApprovals.map((apr) => (
                  <div
                    key={apr.id}
                    className="flex items-center justify-between gap-3 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-zinc-100">
                        {apr.findingTitle}
                      </div>
                      <div className="mt-0.5 truncate font-mono text-[0.75rem] text-zinc-500">
                        {apr.findingId} · {apr.branchName}
                      </div>
                    </div>
                    <Button variant="secondary" size="xs" onClick={() => onNavigate('approvals')}>
                      Review
                    </Button>
                  </div>
                ))}
                {pendingApprovals.map((a) => {
                  const worker = workers.find((w) => w.id === a.workerId);
                  return (
                    <div
                      key={a.id}
                      className="flex items-center justify-between gap-3 px-4 py-3"
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs font-medium text-zinc-100">{a.title}</div>
                        <div className="mt-0.5 truncate text-[0.75rem] text-zinc-500">
                          {worker?.name ?? 'Worker'} · {a.resourceScope.join(', ')}
                        </div>
                      </div>
                      <Button variant="secondary" size="xs" onClick={() => onNavigate('approvals')}>
                        Review
                      </Button>
                    </div>
                  );
                })}
              </>
            )}
          </div>
        </section>

        <section className="flex flex-col rounded-lg border border-zinc-800 bg-[#111114]">
          <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 px-4 py-3">
            <h2 className="text-xs font-semibold text-zinc-100">Response team</h2>
            <Button variant="ghost" size="xs" onClick={() => onNavigate('response-team')}>
              Manage <ArrowRight className="h-3 w-3" />
            </Button>
          </div>

          <div className="divide-y divide-zinc-800/70">
            {workers.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-zinc-500">
                No response team workers loaded yet.
              </div>
            ) : (
              workers.slice(0, 6).map((w) => (
                <button
                  key={w.id}
                  type="button"
                  onClick={() => onSelectWorker(w.id)}
                  className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-zinc-800/40"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <Avatar
                      initials={w.initials}
                      src={w.avatarUrl}
                      color={w.accentColor}
                      size="xs"
                    />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-medium text-zinc-200">{w.name}</div>
                      <div className="truncate text-[0.75rem] text-zinc-500">{w.role}</div>
                    </div>
                  </div>
                  <StatusPill status={w.lifecycle} subtle />
                </button>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
