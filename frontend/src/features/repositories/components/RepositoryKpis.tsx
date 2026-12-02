
interface RepositoryKpisProps {
  kpi: { repoCount: number; entrypoints: number; sinks: number; crossLinks: number; };
}

export function RepositoryKpis({
  kpi,
}: RepositoryKpisProps) {
  return (
    <section className="af-island overflow-hidden">
      <div className="grid grid-cols-2 divide-y divide-dashed divide-[var(--border-subtle-strong)] lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        <div className="p-5 transition-colors hover:bg-[#16161d]/60">
          <div className="af-kpi-label">Registered Repos</div>
          <div className="mt-1.5 af-kpi-value text-zinc-100">
            {kpi.repoCount}
          </div>
          <div className="mt-1 text-[0.75rem] text-zinc-400">
            Active CI/CD pipeline targets
          </div>
        </div>

        <div className="p-5 transition-colors hover:bg-[#16161d]/60">
          <div className="af-kpi-label">Service Pods &amp; Agent Teams</div>
          <div className="mt-1.5 af-kpi-value text-zinc-100">
            {kpi.repoCount} <span className="text-sm font-normal text-zinc-400">·</span> 4
          </div>
          <div className="mt-1 text-[0.75rem] text-zinc-400 tabular-nums">
            4 agent teams across service pods
          </div>
        </div>

        <div className="p-5 transition-colors hover:bg-[#16161d]/60">
          <div className="af-kpi-label">Graphify Entrypoints &amp; Sinks</div>
          <div className="mt-1.5 af-kpi-value text-zinc-100">
            {kpi.entrypoints} <span className="text-sm font-normal text-zinc-400">/</span>{' '}
            {kpi.sinks}
          </div>
          <div className="mt-1 text-[0.75rem] text-zinc-400">
            AST routes &amp; sensitive sinks
          </div>
        </div>

        <div className="p-5 transition-colors hover:bg-[#16161d]/60">
          <div className="af-kpi-label">Cross-Service Channels</div>
          <div className="mt-1.5 af-kpi-value text-zinc-100">
            {kpi.crossLinks}
          </div>
          <div className="mt-1 text-[0.75rem] text-zinc-400">
            HTTP, Kafka, MQ, gRPC links
          </div>
        </div>
      </div>
    </section>
  );
}
