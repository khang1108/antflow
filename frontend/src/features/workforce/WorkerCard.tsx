import type { DigitalWorker } from '@domain/index';
import type { WorkerOperationalMetricsDto } from '@/shared/api/workersApi';
import { Avatar } from '@/shared/ui/Avatar';
import { Button } from '@/shared/ui/Button';
import { SegmentedMeter } from '@/shared/ui/SegmentedMeter';
import { StatusPill } from '@/shared/ui/StatusPill';

interface WorkerCardProps {
  worker: DigitalWorker;
  metrics?: WorkerOperationalMetricsDto;
  onViewProfile: (workerId: string) => void;
}

export function WorkerCard({ worker, metrics, onViewProfile }: WorkerCardProps) {
  const hasActivity = Boolean(metrics && (metrics.runsCount > 0 || metrics.sandboxRuns > 0));
  const activityPct = metrics
    ? Math.min(100, Math.max(hasActivity ? 18 : 0, metrics.runsCount * 14 + metrics.sandboxRuns * 8))
    : 0;

  return (
    <article className="af-island af-island-hover flex min-w-0 flex-col justify-between gap-4 p-5">
      <div className="space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <Avatar
              initials={worker.initials}
              src={worker.avatarUrl}
              color={worker.accentColor}
              size="md"
            />
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-zinc-100">{worker.name}</div>
              <div className="truncate text-[0.75rem] text-zinc-400">
                {worker.role} · {worker.department}
              </div>
            </div>
          </div>
          <StatusPill status={worker.lifecycle} />
        </div>

        <p className="line-clamp-3 min-h-[48px] text-xs leading-relaxed text-zinc-400">
          {worker.summary}
        </p>

        <SegmentedMeter
          value={activityPct}
          segments={18}
          tone={hasActivity ? 'emerald' : 'zinc'}
          compact
        />
      </div>

      <div className="space-y-3 border-t border-dashed border-[#26262f] pt-3">
        <div className="flex items-center justify-between gap-2 text-[0.75rem]">
          {hasActivity && metrics ? (
            <span className="font-mono text-zinc-300 tabular-nums">
              <strong className="font-medium text-zinc-100">
                {metrics.runsCount} {metrics.runsCount === 1 ? 'run' : 'runs'}
              </strong>{' '}
              · ${metrics.estimatedUsd.toFixed(3)}
            </span>
          ) : (
            <span className="text-zinc-500 tabular-nums">Standby · 0 runs</span>
          )}
          <span className="truncate text-zinc-500">
            Owner <strong className="font-medium text-zinc-300">{worker.accountableHumanName}</strong>
          </span>
        </div>

        <Button
          variant="secondary"
          size="sm"
          className="w-full"
          onClick={() => onViewProfile(worker.id)}
        >
          Manage profile
        </Button>
      </div>
    </article>
  );
}
