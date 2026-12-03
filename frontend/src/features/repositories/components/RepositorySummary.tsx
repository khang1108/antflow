import { EnvironmentStatusBadge } from '@/features/repositories/components/EnvironmentStatusBadge';
import {
  formatTargetSourceLabel,
  openRepoConfigModal,
} from '@/features/repositories/repositories.utils';
import {
  type FleetDepartment
} from '@/shared/api/fleetCoordinationApi';
import type { TargetGraphStatsDto } from '@/shared/api/securityApi';
import {
  type RegisteredTargetDto
} from '@/shared/api/securityApi';
import { StatusPill } from '@/shared/ui/StatusPill';
import { GitBranch } from 'lucide-react';

interface RepositorySummaryProps {
  openRepository: (intent: { targetId: string; }) => void;
  target: RegisteredTargetDto;
  dept: FleetDepartment | undefined;
  stats: TargetGraphStatsDto | undefined;
}

export function RepositorySummary({
  openRepository,
  target,
  dept,
  stats,
}: RepositorySummaryProps) {
  return (
    <div className="min-w-0 flex-1 space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
          <button type="button" className="text-left hover:underline underline-offset-4 cursor-pointer" onClick={() => openRepository({ targetId: target.targetId })}>{target.displayName}</button>
        </h2>
        <EnvironmentStatusBadge
          targetId={target.targetId}
          proposal={target.environmentProposal}
          onInspect={() => openRepoConfigModal(target.targetId)}
        />
        {target.gatewayUpstreamUrl && (
          <span
            title={target.gatewayUpstreamUrl}
            className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-0.5 font-mono text-[0.6875rem] text-emerald-300"
          >
            Shield Gateway
          </span>
        )}
        {dept && dept.status !== 'idle' && <StatusPill status={dept.status} />}
      </div>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-400">
        <span className="truncate">{target.githubRepo ?? target.repoRef}</span>
        <span className="inline-flex items-center gap-1.5" aria-label={`Branch: ${target.baseBranch}`}>
          <GitBranch aria-hidden="true" className="h-3.5 w-3.5" />
          {target.baseBranch}
        </span>
      </div>

      <details className="text-xs text-zinc-400">
        <summary className="w-fit cursor-pointer rounded-sm py-1 underline-offset-4 hover:text-zinc-100 hover:underline focus-visible:outline-2 focus-visible:outline-sky-400">
          Repository details
        </summary>
        <div className="mt-2 flex flex-wrap items-center gap-2 font-mono text-[0.6875rem]">
          <span>{target.targetId} · {formatTargetSourceLabel(target.source)}</span>
        {target.hasEnvVars && (
          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-300">
            {target.envKeys?.length ?? 0} env
          </span>
        )}
          {stats ? (
            <span>
              {stats.files} files · {stats.symbols} symbols · {stats.entrypoints} entrypoints · {stats.sinks} sinks · {stats.attackPaths} attack paths · {stats.crossServiceLinksCount} cross-links
            </span>
          ) : <span>Sync to load code details.</span>}
        </div>
      </details>
    </div>
  );
}
