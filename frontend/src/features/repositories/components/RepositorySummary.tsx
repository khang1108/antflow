import {
  formatEcosystemLabel,
  formatLanguageLabel,
  formatTargetSourceLabel
} from '@/features/repositories/repositories.utils';
import { SystemBadge } from '@/features/repositories/SystemsPanel';
import type { useSystems } from '@/features/repositories/useSystems';
import { systemOf } from '@/features/repositories/useSystems';
import {
  type FleetDepartment
} from '@/shared/api/fleetCoordinationApi';
import type { TargetGraphStatsDto } from '@/shared/api/securityApi';
import {
  type RegisteredTargetDto
} from '@/shared/api/securityApi';
import { SegmentedMeter } from '@/shared/ui/SegmentedMeter';
import { StatusPill } from '@/shared/ui/StatusPill';
import {
  GitBranch,
  KeyRound,
  ShieldCheck
} from 'lucide-react';

interface RepositorySummaryProps {
  openRepository: (intent: { targetId: string; }) => void;
  target: RegisteredTargetDto;
  systems: ReturnType<typeof useSystems>;
  dept: FleetDepartment | undefined;
  stats: TargetGraphStatsDto | undefined;
  surfaceRatio: number;
}

export function RepositorySummary({
  openRepository,
  target,
  systems,
  dept,
  stats,
  surfaceRatio,
}: RepositorySummaryProps) {
  return (
    <div className="min-w-0 flex-1 space-y-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
          <button type="button" className="text-left hover:underline underline-offset-4 cursor-pointer" onClick={() => openRepository({ targetId: target.targetId })}>{target.displayName}</button>
        </h2>
        <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-300">
          {target.targetId}
        </span>
        <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
          {formatTargetSourceLabel(target.source)}
        </span>
        <SystemBadge system={systemOf(systems.data, target.targetId)} targetId={target.targetId} />
        {(target.ecosystems && target.ecosystems.length > 0
          ? target.ecosystems
          : null
        )?.map((eco) => (
          <span
            key={eco}
            className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400"
          >
            {formatEcosystemLabel(eco)}
          </span>
        )) ?? (
            <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
              {formatLanguageLabel(target.language)}
            </span>
          )}
        {target.hasEnvVars && (
          <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.6875rem] text-zinc-300">
            <KeyRound className="h-3 w-3 text-zinc-400" />
            {target.envKeys?.length ?? 0} env
          </span>
        )}
        {target.gatewayUpstreamUrl && (
          <span
            title={target.gatewayUpstreamUrl}
            className="inline-flex items-center gap-1 rounded-full border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-0.5 font-mono text-[0.6875rem] text-emerald-300"
          >
            <ShieldCheck className="h-3 w-3" />
            Shield Gateway
          </span>
        )}
        {dept && <StatusPill status={dept.status} />}
      </div>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[0.75rem] text-zinc-400">
        <span className="truncate">{target.repoRef}</span>
        <span className="inline-flex items-center gap-1 text-zinc-400">
          <GitBranch className="h-3 w-3" />
          {target.baseBranch}
        </span>
        {target.githubRepo && (
          <span className="text-zinc-400">GitHub: {target.githubRepo}</span>
        )}
        <span className="text-zinc-400">
          Pod: {target.targetId} · 4 agent teams
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2 pt-1 font-mono text-[0.75rem] tabular-nums">
        {stats ? (
          <>
            <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 text-zinc-300">
              {stats.files} files
            </span>
            <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 text-zinc-300">
              {stats.symbols} symbols
            </span>
            <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 text-zinc-300">
              {stats.entrypoints} entrypoints
            </span>
            <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 text-zinc-300">
              {stats.sinks} sinks
            </span>
            <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 text-zinc-300">
              {stats.attackPaths} attack paths
            </span>
            <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 text-zinc-300">
              {stats.crossServiceLinksCount} cross-links
            </span>
            <div className="ml-auto hidden w-36 sm:block">
              <SegmentedMeter
                value={surfaceRatio}
                segments={14}
                tone={stats.attackPaths > 0 ? 'amber' : 'emerald'}
                compact
              />
            </div>
          </>
        ) : (
          <span className="text-zinc-400">
            Graphify metrics populate after sync
          </span>
        )}
      </div>
    </div>
  );
}
