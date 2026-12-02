import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pause, Play, Send, Square, StopCircle } from 'lucide-react';
import {
  ACTIVE_CAMPAIGN_STATUSES,
  campaignsApi,
  type CampaignAgentRunDto,
  type CampaignDetailDto,
} from '@/shared/api/campaignsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';
import { cn } from '@/shared/lib/cn';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { errorMessage, formatTokens, formatUsd, useEngineerRole } from './useEngineerRole';
import { CandidateRow } from './components/CandidateJudgeList';
import { CampaignWorkspace } from './components/CampaignWorkspace';
import { useAgentCatalog } from './data/useAgentCatalog';
import { adaptCampaignDetail } from './model/campaignRealAdapter';

export type CampaignDetailView = 'details' | 'swarm';

const POLL_MS = 4000;
const RED_LEAD = 'red-lead';

function Section({ title, children, testId }: { title: string; children: React.ReactNode; testId?: string }) {
  return (
    <section className="af-subcard space-y-2 p-4" data-testid={testId}>
      <h3 className="text-xs font-semibold text-zinc-100">{title}</h3>
      {children}
    </section>
  );
}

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
  const workers = useWorkforceStore((s) => s.workers);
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

  const workerRoles = useMemo(() => new Map(workers.map((w) => [w.id, w.role])), [workers]);
  const swarmRecord = useMemo(
    () => (detail ? adaptCampaignDetail(detail, { ...(catalog.status === 'ready' ? { catalog: catalog.agents } : {}), workerRoles }) : null),
    [detail, catalog, workerRoles],
  );

  if (!detail || !swarmRecord) {
    return <div className="af-island p-6 text-[0.75rem] text-zinc-500">{error ?? 'Loading campaign…'}</div>;
  }
  const { campaign, agentRuns, candidates, entries, principals, judgeSessions } = detail;
  const workerName = (id: string) => workers.find((w) => w.id === id)?.name ?? id;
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

      <Section title="Campaign">
        <div className="flex flex-wrap items-center gap-2 text-[0.75rem] text-zinc-400">
          <StatusPill status={campaign.status} />
          {campaign.control !== 'run' && <StatusPill status={campaign.control === 'paused' ? 'paused' : 'aborted'} />}
          <span>{campaign.kind}</span>
          <span className="font-mono text-zinc-500">{campaign.id}</span>
          <span>
            steps {campaign.budgetStepsUsed}/{campaign.budgetStepsMax}
          </span>
          <span>
            {formatTokens(totalTokens)} tokens · {formatUsd(totalUsd)}
          </span>
        </div>
        <ul className="flex flex-wrap gap-1.5 text-[0.6875rem]">
          {(campaign.members.length > 0 ? campaign.members : [{ targetId: campaign.targetId, displayName: campaign.targetId, exposure: 'public' as const, commitSha: null }]).map(
            (m, index) => (
              <li key={m.targetId} className="rounded-full border border-[#26262f] px-2.5 py-0.5 text-zinc-300">
                {index === 0 && <span className="text-zinc-500">entry · </span>}
                {m.displayName} <span className="text-zinc-500">({m.exposure})</span>
                {m.commitSha && <span className="ml-1 font-mono text-zinc-600">{m.commitSha.slice(0, 8)}</span>}
              </li>
            ),
          )}
        </ul>

        {isEngineer && active && (
          <div className="space-y-2 border-t border-dashed border-[#26262f] pt-2" data-testid="campaign-steering">
            <div className="flex flex-wrap gap-1.5">
              {campaign.control === 'paused' ? (
                <Button size="xs" variant="secondary" disabled={busy} onClick={() => void act(() => campaignsApi.steerCampaign(campaign.id, 'resume'))}>
                  <Play className="h-3 w-3" /> Resume
                </Button>
              ) : (
                <Button
                  size="xs"
                  variant="secondary"
                  disabled={busy || campaign.control === 'stop_requested'}
                  onClick={() => void act(() => campaignsApi.steerCampaign(campaign.id, 'pause'))}
                >
                  <Pause className="h-3 w-3" /> Pause
                </Button>
              )}
              <Button
                size="xs"
                variant="danger"
                disabled={busy || campaign.control === 'stop_requested'}
                onClick={() => void act(() => campaignsApi.steerCampaign(campaign.id, 'stop'))}
              >
                <Square className="h-3 w-3" /> Stop campaign
              </Button>
            </div>
            <div className="flex gap-2">
              <input
                className="af-capsule-input w-full"
                placeholder="Hint for red-lead, e.g. “the refund route trusts a header from the gateway”"
                maxLength={2000}
                value={hint}
                onChange={(e) => setHint(e.target.value)}
              />
              <Button
                size="sm"
                variant="secondary"
                disabled={busy || hint.trim().length === 0}
                onClick={() =>
                  void act(async () => {
                    await campaignsApi.addHint(campaign.id, hint.trim());
                    setHint('');
                  })
                }
              >
                <Send className="h-3 w-3" /> Send
              </Button>
            </div>
            <p className="text-[0.6875rem] text-zinc-600">
              A hint is guidance only: it never widens scope, relaxes rules of engagement or skips a playbook. Stopping a campaign skips judging.
            </p>
          </div>
        )}
      </Section>

      <Section title="Agents" testId="campaign-agent-tree">
        <AgentRows runs={leadRuns} workerName={workerName} />
        <div className="ml-4 border-l border-dashed border-[#2b2b34] pl-3">
          <AgentRows
            runs={subRuns}
            workerName={workerName}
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

      <Section title={`Blackboard (${entries.length})`}>
        <ul className="max-h-[28rem] space-y-1.5 overflow-y-auto">
          {entries.map((e) => (
            <li
              key={e.id}
              className={cn('rounded-xl border px-2.5 py-1.5 text-[0.6875rem]', e.kind === 'human_hint' ? 'border-sky-500/30 bg-sky-500/5' : 'border-[#26262f]')}
            >
              <div className="flex justify-between gap-2 text-zinc-500">
                <span>
                  <span className="font-mono text-zinc-300">{e.authorAgent}</span> · {e.kind}
                  {e.relatedPlaybookId && ` · ${e.relatedPlaybookId}`}
                </span>
                <span>{new Date(e.createdAt).toLocaleTimeString()}</span>
              </div>
              <p className="mt-0.5 whitespace-pre-wrap break-words text-zinc-300">{e.body}</p>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}

function AgentRows({
  runs,
  workerName,
  stopped = [],
  onStop,
  busy = false,
}: {
  runs: CampaignAgentRunDto[];
  workerName: (id: string) => string;
  stopped?: string[];
  onStop?: (agent: string) => void;
  busy?: boolean;
}) {
  return (
    <ul className="space-y-1">
      {runs.map((r) => (
        <li key={r.id} className="rounded-xl border border-[#26262f] px-2.5 py-1.5 text-[0.6875rem] text-zinc-400">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <span className="font-mono text-zinc-100">{r.agent}</span>
              {r.playbookId && <span className="text-zinc-500"> · {r.playbookId}</span>}
              <span className="text-zinc-500"> · {workerName(r.workerId)}</span>
            </span>
            <span className="flex items-center gap-2">
              <span className="font-mono">{r.modelId}</span>
              {r.effort && <span>{r.effort}</span>}
              <span>{r.steps} steps</span>
              <span>{formatTokens(r.inputTokens + r.outputTokens)} tok</span>
              <span>{formatUsd(r.estimatedUsd)}</span>
              {onStop && !stopped.includes(r.agent) && (
                <button
                  type="button"
                  className="text-rose-300/80 hover:text-rose-300"
                  disabled={busy}
                  onClick={() => onStop(r.agent)}
                  aria-label={`Stop ${r.agent}`}
                  title={`Stop every further run of ${r.agent} in this campaign`}
                >
                  <StopCircle className="h-3.5 w-3.5" />
                </button>
              )}
            </span>
          </div>
          {r.finishedAt === null && <p className="mt-0.5 text-sky-300/80">running</p>}
          {(r.stopReason || r.summary) && (
            <p className="mt-0.5 break-words text-zinc-500">
              {r.stopReason && <span className="text-zinc-400">{r.stopReason}</span>}
              {r.stopReason && r.summary && ' — '}
              {r.summary}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
