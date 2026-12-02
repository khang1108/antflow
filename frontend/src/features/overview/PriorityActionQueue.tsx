import type { TelemetryDashboardResponse } from '@/shared/api/telemetryApi';
import { InsightCard } from '@/shared/ui/IslandCard';
import type { AppRoute } from '@/store/useAppStore';
import { ArrowRight, CheckCircle2, ShieldCheck } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { PriorityQueueItem, QueueTone, buildPriorityQueueItems } from './model/priorityQueueItems';

interface PriorityActionQueueProps {
  dashboard: TelemetryDashboardResponse | null;
  onNavigate: (route: AppRoute) => void;
  onOpenIncident: (incidentId: string) => void;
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
    return buildPriorityQueueItems(dashboard, nowMs);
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
