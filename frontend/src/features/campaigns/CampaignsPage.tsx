import { useCallback, useEffect, useMemo, useState } from 'react';
import { Crosshair, RefreshCw } from 'lucide-react';
import {
  ACTIVE_CAMPAIGN_STATUSES,
  campaignsApi,
  type CampaignDto,
  type CampaignKindDto,
  type CampaignStatusDto,
} from '@/shared/api/campaignsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusPill } from '@/shared/ui/StatusPill';
import { cn } from '@/shared/lib/cn';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { CampaignDetail } from './CampaignDetail';
import { errorMessage } from './useEngineerRole';

const POLL_MS = 4000;
const CAMPAIGN_STATUSES: readonly CampaignStatusDto[] = [
  'planning',
  'running',
  'awaiting_confirmation',
  'closed_confirmed',
  'closed_clean',
  'closed_inconclusive',
  'failed',
  'cancelled',
];

function scopeLabel(c: CampaignDto): string {
  if (c.members.length > 1) return `${c.members.map((m) => m.targetId).join(' + ')}`;
  return c.targetId;
}

/**
 * Plan 7.1 / design §3, §10: every red-team campaign of the org (audit, advisory chain, focused
 * runtime runs). The detail shows the agent tree under red-lead, the blackboard, each candidate
 * with the arbiter-judge's verdict and cited requests, and live steering for engineers.
 */
export function CampaignsPage() {
  // Read once: the page remounts on every navigation, and openCampaign() always navigates here.
  const intent = useWorkforceStore((state) => state.campaignNavIntent);
  const [campaigns, setCampaigns] = useState<CampaignDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(intent?.campaignId ?? null);
  const [kind, setKind] = useState<CampaignKindDto | 'all'>('all');
  const [activeOnly, setActiveOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [outcome, setOutcome] = useState<CampaignStatusDto | 'all'>('all');
  const targetFilter = intent?.campaignId ? undefined : intent?.targetId;
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await campaignsApi.listAllCampaigns({
        ...(kind !== 'all' ? { kind } : {}),
        ...(outcome !== 'all' ? { status: outcome } : {}),
        ...(targetFilter ? { targetId: targetFilter } : {}),
        limit: 100,
      });
      setCampaigns(res.campaigns);
      setSelectedId((prev) => prev ?? res.campaigns[0]?.id ?? null);
      setError(null);
    } catch (err) {
      setError(errorMessage(err, 'Could not load campaigns'));
    } finally {
      setLoading(false);
    }
  }, [kind, outcome, targetFilter]);

  useEffect(() => {
    // Deferred so no state is set synchronously inside the effect.
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return campaigns.filter(
      (c) =>
        (!activeOnly || ACTIVE_CAMPAIGN_STATUSES.includes(c.status)) &&
        (!needle || `${c.id} ${c.targetId} ${c.systemId ?? ''} ${c.members.map((m) => m.displayName).join(' ')}`.toLowerCase().includes(needle)),
    );
  }, [activeOnly, campaigns, query]);
  const anyActive = campaigns.some((c) => ACTIVE_CAMPAIGN_STATUSES.includes(c.status));
  useEffect(() => {
    if (!anyActive) return;
    const timer = window.setInterval(() => void load(), POLL_MS * 2);
    return () => window.clearInterval(timer);
  }, [anyActive, load]);

  return (
    <div className="space-y-4" data-testid="campaigns-page">
      <PageHeader
        title="Red-team campaigns"
        subtitle="Red-lead and its hunters attack a whole system in a sandbox; only an exploit the arbiter-judge confirms becomes an incident."
        actions={
          <Button type="button" size="sm" variant="secondary" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} /> Refresh
          </Button>
        }
      />
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <div className="flex flex-wrap items-center gap-2 text-[0.75rem]">
        {(['all', 'audit', 'advisory', 'runtime'] as const).map((k) => (
          <button
            key={k}
            type="button"
            className={cn('rounded-full border px-3 py-1', kind === k ? 'border-zinc-500 text-zinc-100' : 'border-[#26262f] text-zinc-500')}
            onClick={() => setKind(k)}
          >
            {k === 'all' ? 'All kinds' : k}
          </button>
        ))}
        <label className="ml-2 inline-flex items-center gap-1.5 text-zinc-400">
          <input type="checkbox" checked={activeOnly} onChange={(e) => setActiveOnly(e.target.checked)} /> Running only
        </label>
        <select
          aria-label="Outcome"
          className="af-capsule-select"
          value={outcome}
          onChange={(e) => setOutcome(e.target.value as CampaignStatusDto | 'all')}
        >
          <option value="all">All outcomes</option>
          {CAMPAIGN_STATUSES.map((status) => (
            <option key={status} value={status}>
              {status.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
        <input
          aria-label="Search campaigns"
          className="af-capsule-input"
          placeholder="Campaign, target or system"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {targetFilter && <span className="text-zinc-500">target {targetFilter}</span>}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <ul className="af-island max-h-[75vh] space-y-1 overflow-y-auto p-2" aria-label="Campaigns">
          {visible.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                onClick={() => setSelectedId(c.id)}
                className={cn(
                  'w-full rounded-2xl border px-3 py-2 text-left',
                  selectedId === c.id ? 'border-zinc-600 bg-[#18181f]' : 'border-transparent hover:bg-[#16161d]',
                )}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-medium text-zinc-100">{scopeLabel(c)}</span>
                  <StatusPill status={c.control === 'paused' ? 'paused' : c.status} />
                </div>
                <div className="mt-1 flex flex-wrap gap-x-2 text-[0.6875rem] text-zinc-500">
                  <span>{c.kind}</span>
                  {c.systemId && c.members.length > 1 && <span className="font-mono">{c.systemId}</span>}
                  <span>
                    steps {c.budgetStepsUsed}/{c.budgetStepsMax}
                  </span>
                  <span>{new Date(c.createdAt).toLocaleString()}</span>
                </div>
              </button>
            </li>
          ))}
          {visible.length === 0 && (
            <li className="flex items-center gap-2 p-3 text-[0.75rem] text-zinc-500">
              <Crosshair className="h-3.5 w-3.5" /> No campaigns yet. Start an audit from Signal Sources.
            </li>
          )}
        </ul>

        {selectedId ? (
          <CampaignDetail
            key={selectedId}
            campaignId={selectedId}
            onChanged={() => void load()}
            {...(intent?.campaignId === selectedId && intent.view ? { initialView: intent.view } : {})}
          />
        ) : (
          <div className="af-island p-6 text-[0.75rem] text-zinc-500">Select a campaign.</div>
        )}
      </div>
    </div>
  );
}
