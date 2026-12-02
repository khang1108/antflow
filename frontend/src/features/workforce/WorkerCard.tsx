import type { DigitalWorker } from '@domain/index';
import type { WorkerOperationalMetricsDto } from '@/shared/api/workersApi';
import { Avatar } from '@/shared/ui/Avatar';
import { Button } from '@/shared/ui/Button';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { agentsOwnedBy, useAgentCatalog, type AgentCatalogState } from '@/features/campaigns/data/useAgentCatalog';
import { StatusPill } from '@/shared/ui/StatusPill';

interface WorkerCardProps {
  worker: DigitalWorker;
  metrics?: WorkerOperationalMetricsDto;
  onViewProfile: (workerId: string) => void;
}

export function WorkerCard({ worker, metrics, onViewProfile }: WorkerCardProps) {
  const openCampaign = useWorkforceStore((state) => state.openCampaign);
  const catalog = useAgentCatalog();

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

        <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
          <span>{agentCountLabel(catalog, worker.role)}</span>
          <Button size="xs" variant="ghost" onClick={() => openCampaign({})}>Campaigns ↗</Button>
        </div>
      </div>

      <div className="space-y-3 border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
        <div className="flex items-center justify-between gap-2 text-[0.75rem]">
          <span className="text-zinc-400 tabular-nums" title="Legacy attribution is not authoritative for campaign agent activity or cost.">
            {metrics ? `Legacy runs: ${metrics.runsCount}` : 'Usage unavailable'}
          </span>
          <span className="truncate text-zinc-400">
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

function agentCountLabel(catalog: AgentCatalogState, role: string): string {
  if (catalog.status === 'loading') return 'Loading agents…';
  if (catalog.status === 'error') return 'Agent catalog unavailable';
  const count = agentsOwnedBy(catalog.agents, role).length;
  return count === 1 ? '1 agent definition' : `${count} agent definitions`;
}
