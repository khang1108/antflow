import { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, Bot, Pencil } from 'lucide-react';
import {
  AGENT_TEAM_LABELS,
  AGENT_TEAMS,
  campaignsApi,
  type AgentCatalogEntryDto,
  type AgentCostDto,
  type AgentTeamDto,
  type PlaybookCatalogEntryDto,
} from '@/shared/api/campaignsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusPill } from '@/shared/ui/StatusPill';
import { cn } from '@/shared/lib/cn';
import { errorMessage, useEngineerRole } from './useEngineerRole';

const TEAM_DESCRIPTIONS: Record<AgentTeamDto, string> = {
  red: 'Offensive discovery, planning, probing & patch breaking',
  blue: 'Root-cause analysis, fix engineering, regression tests & containment review',
  arbiter: 'Independent exploit confirmation, patch verification & gatekeeper advisory review',
  intel: 'Advisory triage, threat intel digest & runtime anomaly triage',
};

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
            <section className="af-subcard space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs text-zinc-100">
                  <BookOpen className="h-3.5 w-3.5 text-zinc-400" />
                  <span className="font-mono">{current.id}</span>
                  <span className="text-zinc-500">
                    shipped v{current.shippedVersion} · campaigns use v{current.activeVersion}
                  </span>
                </div>
                {isEngineer && !draft && (
                  <Button
                    size="xs"
                    variant="secondary"
                    onClick={() => setDraft({ markdown: activeVersion?.markdown ?? current.markdown, rationale: '' })}
                  >
                    <Pencil className="h-3 w-3" /> Propose edit
                  </Button>
                )}
              </div>
              <p className="text-[0.6875rem] text-zinc-500">
                Basis: {current.frontmatter.basis.join(', ')} · campaign kinds: {current.frontmatter.campaign_kinds.join(', ')}
              </p>

              {draft ? (
                <div className="space-y-2">
                  <textarea
                    className="af-capsule-input h-96 w-full font-mono text-[0.6875rem]"
                    value={draft.markdown}
                    onChange={(e) => setDraft({ ...draft, markdown: e.target.value })}
                    aria-label="Playbook markdown"
                  />
                  <input
                    className="af-capsule-input w-full"
                    placeholder="Why this change (shown to the approver)"
                    maxLength={2000}
                    value={draft.rationale}
                    onChange={(e) => setDraft({ ...draft, rationale: e.target.value })}
                  />
                  <p className="text-[0.6875rem] text-zinc-500">
                    Validated like a shipped file (frontmatter schema, same id). Regression: not available — activation needs a second engineer.
                  </p>
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setDraft(null)} disabled={busy}>
                      Cancel
                    </Button>
                    <Button size="sm" variant="primary" onClick={() => void propose()} disabled={busy || draft.rationale.trim().length === 0}>
                      Propose version
                    </Button>
                  </div>
                </div>
              ) : (
                <pre className="max-h-[32rem] overflow-auto whitespace-pre-wrap rounded-xl bg-[#0f0f13] p-3 font-mono text-[0.6875rem] text-zinc-300">
                  {activeVersion?.markdown ?? current.markdown}
                </pre>
              )}

              {current.versions.length > 0 && (
                <div>
                  <h4 className="mb-1 text-[0.75rem] font-semibold text-zinc-200">Org versions</h4>
                  <ul className="space-y-1 text-[0.6875rem] text-zinc-400">
                    {current.versions.map((v) => (
                      <li key={v.id} className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-zinc-200">v{v.version}</span>
                        <StatusPill status={v.status === 'proposed' ? 'pending' : v.status === 'active' ? 'active' : v.status} subtle />
                        <span>{v.rationale}</span>
                        <span className="text-zinc-600">regression: not available · {new Date(v.createdAt).toLocaleString()}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </section>
          )}
        </div>
      ) : (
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
      )}
    </div>
  );
}
