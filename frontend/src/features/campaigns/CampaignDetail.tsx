import {
  ACTIVE_CAMPAIGN_STATUSES,
  campaignsApi,
  type CampaignDetailDto
} from '@/shared/api/campaignsApi';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AgentRows } from './components/AgentRows';
import { CampaignBoardEntries } from './components/CampaignBoardEntries';
import { CampaignControls } from './components/CampaignControls';
import { Section } from './components/CampaignSection';
import { CampaignWorkspace } from './components/CampaignWorkspace';
import { CandidateRow } from './components/CandidateJudgeList';
import { useAgentCatalog } from './data/useAgentCatalog';
import { adaptCampaignDetail } from './model/campaignRealAdapter';
import { errorMessage, useEngineerRole } from './useEngineerRole';

export type CampaignDetailView = 'details' | 'swarm';

const POLL_MS = 4000;
const RED_LEAD = 'red-lead';

export function CampaignDetail({
  campaignId,
  onChanged,
  initialView = 'details',
}: {
  campaignId: string;
  onChanged: () => void;
  initialView?: CampaignDetailView;
}) {
  const isEngineer = useEngineerRole();
  const catalog = useAgentCatalog();
  const [view, setView] = useState<CampaignDetailView>(initialView);
  const [detail, setDetail] = useState<CampaignDetailDto | null>(null);
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setDetail(await campaignsApi.getCampaign(campaignId));
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Could not load campaign'));
    }
  }, [campaignId]);

  useEffect(() => {
    // Deferred so no state is set synchronously inside the effect.
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const active = detail ? ACTIVE_CAMPAIGN_STATUSES.includes(detail.campaign.status) : false;
  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => window.clearInterval(timer);
  }, [active, load]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
      onChanged();
    } catch (err) {
      setError(errorMessage(err, 'Action failed'));
    } finally {
      setBusy(false);
    }
  };

  const swarmRecord = useMemo(
    () => (detail ? adaptCampaignDetail(detail, catalog.status === 'ready' ? { catalog: catalog.agents } : {}) : null),
    [detail, catalog],
  );

  if (!detail || !swarmRecord) {
    return <div className="af-island p-6 text-[0.75rem] text-zinc-500">{error ?? 'Loading campaign…'}</div>;
  }
  const { campaign, agentRuns, candidates, entries, principals, judgeSessions } = detail;
  const totalUsd = agentRuns.some((r) => r.estimatedUsd !== null)
    ? agentRuns.reduce((sum, r) => sum + (r.estimatedUsd ?? 0), 0)
    : null;
  const totalTokens = agentRuns.reduce((sum, r) => sum + r.inputTokens + r.outputTokens, 0);
  const leadRuns = agentRuns.filter((r) => r.agent === RED_LEAD);
  const subRuns = agentRuns.filter((r) => r.agent !== RED_LEAD);
  const runningAgents = new Set(subRuns.map((r) => r.agent));

  const viewSwitch = (
    <div className="af-pill-tabs inline-flex" role="tablist" aria-label="Campaign view">
      {(['details', 'swarm'] as const).map((id) => (
        <button key={id} type="button" role="tab" aria-selected={view === id} onClick={() => setView(id)}>
          {id === 'details' ? 'Details' : 'Swarm'}
        </button>
      ))}
    </div>
  );

  if (view === 'swarm') {
    return (
      <div className="space-y-3" data-testid="campaign-detail">
        {viewSwitch}
        {error && <InlineAlert tone="danger">{error}</InlineAlert>}
        <CampaignWorkspace key={campaign.id} record={swarmRecord} detail={detail} live={active} />
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="campaign-detail">
      {viewSwitch}
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <CampaignControls
        campaign={campaign}
        totalTokens={totalTokens}
        totalUsd={totalUsd}
        isEngineer={isEngineer}
        active={active}
        busy={busy}
        act={act}
        hint={hint}
        setHint={setHint}
      />

      <Section title="Agents" testId="campaign-agent-tree">
        <AgentRows runs={leadRuns} />
        <div className="ml-4 border-l border-dashed border-[#2b2b34] pl-3">
          <AgentRows
            runs={subRuns}
            stopped={campaign.stoppedAgents}
            onStop={
              isEngineer && active
                ? (agent) => void act(() => campaignsApi.stopAgent(campaign.id, agent))
                : undefined
            }
            busy={busy}
          />
          {subRuns.length === 0 && <p className="text-[0.6875rem] text-zinc-600">No sub-agent has started yet.</p>}
        </div>
        {campaign.stoppedAgents.filter((a) => !runningAgents.has(a)).length > 0 && (
          <p className="text-[0.6875rem] text-amber-300/80">Stopped by a human: {campaign.stoppedAgents.join(', ')}</p>
        )}
      </Section>

      <Section title="Playbook coverage">
        <ul className="space-y-1 text-[0.75rem]">
          {campaign.playbookRuns.map((run) => (
            <li key={run.playbookId} className="flex items-center justify-between gap-2">
              <span className="font-mono text-zinc-300">
                {run.playbookId} v{run.playbookVersion}
              </span>
              <span className="text-zinc-500">
                {run.cellsRun}/{run.cellsGenerated} cells · <StatusPill status={run.status} subtle />
              </span>
            </li>
          ))}
          {campaign.playbookRuns.length === 0 && <li className="text-zinc-600">No applicable playbook.</li>}
        </ul>
      </Section>

      <Section title={`Candidates (${candidates.length})`} testId="campaign-candidates">
        <ul className="space-y-2">
          {candidates.map((c) => (
            <CandidateRow key={c.id} candidate={c} judge={judgeSessions[c.id] ?? []} />
          ))}
          {candidates.length === 0 && <li className="text-[0.75rem] text-zinc-600">No candidate submitted.</li>}
        </ul>
      </Section>

      {principals.length > 0 && (
        <Section title="Test principals (names only)">
          <ul className="space-y-1 text-[0.75rem] text-zinc-400">
            {principals.map((p) => (
              <li key={`${p.service ?? ''}:${p.name}`}>
                <span className="font-mono text-zinc-200">{p.name}</span>
                {p.service && <span className="text-zinc-600"> @ {p.service}</span>} — {p.description}
                {p.ownedObjects.length > 0 && <span className="text-zinc-600"> · owns {p.ownedObjects.join(', ')}</span>}
              </li>
            ))}
          </ul>
        </Section>
      )}

      <CampaignBoardEntries entries={entries} />

    </div>
  );
}
