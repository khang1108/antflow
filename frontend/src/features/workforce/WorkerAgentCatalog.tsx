import { agentsOwnedBy, useAgentCatalog } from '@/features/campaigns/data/useAgentCatalog';

/** Agent definitions a core worker owns, from the backend catalog. Not a list of running sessions. */
export function WorkerAgentCatalog({ role }: { role: string }) {
  const catalog = useAgentCatalog();
  return (
    <section className="af-island space-y-2 p-5" aria-label="Agents under this worker">
      <h2 className="text-sm font-semibold text-zinc-100">Agents under this worker</h2>
      <p className="text-[0.75rem] text-zinc-500">
        Definition catalog, not active sessions. Model and IAM stay governed by the worker.
      </p>
      {catalog.status === 'loading' && (
        <div className="h-10 animate-pulse rounded-xl bg-[#17171d]" role="status" aria-label="Loading agent catalog" />
      )}
      {catalog.status === 'error' && <p className="text-[0.75rem] text-amber-400">Agent catalog unavailable.</p>}
      {catalog.status === 'ready' && <AgentList agents={agentsOwnedBy(catalog.agents, role)} />}
    </section>
  );
}

function AgentList({ agents }: { agents: ReturnType<typeof agentsOwnedBy> }) {
  if (agents.length === 0) return <p className="text-[0.75rem] text-zinc-500">This worker owns no agent definitions.</p>;
  return (
    <ul className="space-y-1.5">
      {agents.map((agent) => (
        <li key={agent.name} className="flex flex-wrap items-baseline gap-x-2 text-[0.75rem]">
          <strong className="font-mono font-medium text-zinc-200">{agent.name}</strong>
          <span className="text-zinc-500">
            {agent.team} · {agent.stage} · effort {agent.effort}
          </span>
        </li>
      ))}
    </ul>
  );
}
