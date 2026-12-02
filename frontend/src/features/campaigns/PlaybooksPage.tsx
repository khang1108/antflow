import {
  campaignsApi,
  type AgentCatalogEntryDto,
  type AgentCostDto,
  type PlaybookCatalogEntryDto
} from '@/shared/api/campaignsApi';
import { cn } from '@/shared/lib/cn';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { PageHeader } from '@/shared/ui/PageHeader';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AgentCatalog } from './components/AgentCatalog';
import { PlaybookEditor } from './components/PlaybookEditor';
import { errorMessage, useEngineerRole } from './useEngineerRole';

/**
 * Playbooks & Agents catalog: what the engine ships, each team's effective model/enablement
 * settings (configured in Settings -> AI models), tool allowlist, and agent run costs.
 */
export function PlaybooksPage() {
  const isEngineer = useEngineerRole();
  const [tab, setTab] = useState<'playbooks' | 'agents'>('playbooks');
  const [playbooks, setPlaybooks] = useState<PlaybookCatalogEntryDto[]>([]);
  const [agents, setAgents] = useState<AgentCatalogEntryDto[]>([]);
  const [agentCosts, setAgentCosts] = useState<AgentCostDto[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [draft, setDraft] = useState<{ markdown: string; rationale: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [p, a, c] = await Promise.all([
        campaignsApi.listPlaybooks(),
        campaignsApi.listAgents(),
        campaignsApi.agentCosts().catch(() => ({ agentCosts: [] as AgentCostDto[] })),
      ]);
      setPlaybooks(p.playbooks);
      setAgents(a.agents);
      setAgentCosts(c.agentCosts);
      setSelected((prev) => prev ?? p.playbooks[0]?.id ?? null);
    } catch (err) {
      setError(errorMessage(err, 'Could not load the catalog'));
    }
  }, []);

  const costsByAgent = useMemo(() => {
    const map = new Map<string, { runs: number; tokens: number; usd: number; hasUsd: boolean }>();
    for (const row of agentCosts) {
      const prev = map.get(row.agent) ?? { runs: 0, tokens: 0, usd: 0, hasUsd: false };
      prev.runs += row.runs;
      prev.tokens += row.inputTokens + row.outputTokens;
      if (row.estimatedUsd !== null) {
        prev.usd += row.estimatedUsd;
        prev.hasUsd = true;
      }
      map.set(row.agent, prev);
    }
    return map;
  }, [agentCosts]);

  useEffect(() => {
    // Deferred so no state is set synchronously inside the effect.
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const current = playbooks.find((p) => p.id === selected) ?? null;
  const activeVersion = current?.versions.find((v) => v.status === 'active') ?? null;

  const propose = async () => {
    if (!current || !draft) return;
    setBusy(true);
    setError(null);
    try {
      const res = await campaignsApi.proposePlaybookVersion(current.id, draft);
      setNotice(`Version ${res.version.version} proposed. A second engineer must activate it under Approvals.`);
      setDraft(null);
      await load();
    } catch (err) {
      setError(errorMessage(err, 'Could not propose the version'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="playbooks-page">
      <PageHeader title="Playbooks & agents" subtitle="The floor every campaign must cover, and the agents that run it." />
      <div className="flex gap-2 text-[0.75rem]">
        {(['playbooks', 'agents'] as const).map((t) => (
          <button
            key={t}
            type="button"
            className={cn('rounded-full border px-3 py-1', tab === t ? 'border-zinc-500 text-zinc-100' : 'border-[#26262f] text-zinc-500')}
            onClick={() => setTab(t)}
          >
            {t === 'playbooks' ? 'Playbooks' : 'Agents'}
          </button>
        ))}
      </div>
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {notice && <InlineAlert tone="success">{notice}</InlineAlert>}

      {tab === 'playbooks' ? (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,18rem)_minmax(0,1fr)]">
          <ul className="af-island space-y-1 p-2">
            {playbooks.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => {
                    setSelected(p.id);
                    setDraft(null);
                  }}
                  className={cn('w-full rounded-2xl px-3 py-2 text-left text-xs', selected === p.id ? 'bg-[#18181f] text-zinc-100' : 'text-zinc-400 hover:bg-[#16161d]')}
                >
                  <span className="font-mono">{p.id}</span>
                  <span className="ml-2 text-[0.6875rem] text-zinc-500">
                    v{p.activeVersion}
                    {p.activeVersion !== p.shippedVersion && ' (org)'}
                  </span>
                </button>
              </li>
            ))}
          </ul>

          {current && (
            <PlaybookEditor
              current={current}
              activeVersion={activeVersion}
              isEngineer={isEngineer}
              draft={draft}
              setDraft={setDraft}
              busy={busy}
              propose={propose}
            />

          )}
        </div>
      ) : (
        <AgentCatalog agents={agents} costsByAgent={costsByAgent} />

      )}
    </div>
  );
}
