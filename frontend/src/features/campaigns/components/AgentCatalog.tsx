import {
  AGENT_TEAM_LABELS,
  AGENT_TEAMS,
  type AgentCatalogEntryDto,
  type AgentTeamDto
} from '@/shared/api/campaignsApi';
import { cn } from '@/shared/lib/cn';
import { Bot } from 'lucide-react';

const TEAM_DESCRIPTIONS: Record<AgentTeamDto, string> = {
  red: 'Offensive discovery, planning, probing & patch breaking',
  blue: 'Root-cause analysis, fix engineering, regression tests & containment review',
  arbiter: 'Independent exploit confirmation, patch verification & gatekeeper advisory review',
  intel: 'Advisory triage, threat intel digest & runtime anomaly triage',
};

export function AgentCatalog({
  agents,
  costsByAgent,
}: {
  agents: AgentCatalogEntryDto[];
  costsByAgent: Map<string, { runs: number; tokens: number; usd: number; hasUsd: boolean }>;
}) {
  return (
    <div className="space-y-5">
      {AGENT_TEAMS.map((team) => {
        const teamAgents = agents.filter((a) => a.team === team);
        if (teamAgents.length === 0) return null;
        return (
          <section key={team} className="space-y-2.5">
            <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-200">
                  {AGENT_TEAM_LABELS[team]} ({teamAgents.length})
                </h3>
                <p className="text-[0.6875rem] text-zinc-500">{TEAM_DESCRIPTIONS[team]}</p>
              </div>
            </div>
            <ul className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {teamAgents.map((a) => {
                const spend = costsByAgent.get(a.name);
                return (
                  <li key={a.name} className="af-subcard space-y-1.5 p-4 text-[0.75rem]">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-zinc-100">
                      <div className="flex items-center gap-2">
                        <Bot className="h-3.5 w-3.5 text-zinc-400" />
                        <span className="font-mono">{a.name}</span>
                        <span
                          className={cn(
                            'rounded-full border px-2 py-0.25 text-[0.625rem] font-medium',
                            a.setting.enabled
                              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                              : 'border-rose-500/30 bg-rose-500/10 text-rose-300',
                          )}
                        >
                          {a.setting.enabled ? 'Enabled' : `Disabled (${a.setting.disabledBy ?? 'agent'})`}
                        </span>
                      </div>
                      <span className="text-[0.6875rem] text-zinc-500">
                        effort {a.effort}
                        {a.setting.effortCeiling ? ` (cap ${a.setting.effortCeiling})` : ''} · ≤{a.maxSteps} steps
                      </span>
                    </div>
                    <p className="text-[0.6875rem] text-zinc-400">
                      Model:{' '}
                      <span className="font-mono text-zinc-200">
                        {a.setting.modelId ?? 'Org default'}
                      </span>
                      {spend && spend.runs > 0 && (
                        <span className="ml-2 text-zinc-500">
                          · {spend.runs} run{spend.runs === 1 ? '' : 's'} · {spend.tokens.toLocaleString()} tok
                          {spend.hasUsd ? ` · $${spend.usd.toFixed(4)}` : ''}
                        </span>
                      )}
                    </p>
                    <p className="text-[0.6875rem] text-zinc-500">
                      Tools: {a.tools.join(', ') || 'none'}
                    </p>
                    {a.playbooks.length > 0 && (
                      <p className="text-[0.6875rem] text-zinc-500">Playbooks: {a.playbooks.join(', ')}</p>
                    )}
                    {a.output && <p className="text-[0.6875rem] text-zinc-500">Output contract: {a.output}</p>}
                    <details>
                      <summary className="cursor-pointer text-[0.6875rem] text-zinc-400">System prompt</summary>
                      <pre className="mt-1 max-h-72 overflow-auto whitespace-pre-wrap rounded-xl bg-[#0f0f13] p-2 font-mono text-[0.625rem] text-zinc-400">
                        {a.systemPrompt}
                      </pre>
                    </details>
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
