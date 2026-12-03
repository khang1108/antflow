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
import { Select } from '@/shared/ui/Select';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { PageHeader } from '@/shared/ui/PageHeader';
import { cn } from '@/shared/lib/cn';
import { useAppStore } from '@/store/useAppStore';
import { CampaignDetail } from './CampaignDetail';
import { campaignOriginLabel, campaignScopeLabel, campaignStatusText } from './components/trace/campaignStatusText';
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

/**
 * Plan 7.1 / design §3, §10: every red-team campaign of the org (audit, advisory chain, focused
 * runtime runs). The detail is one trace: the agent tree under red-lead with each candidate and
 * its arbiter-judge sessions, the board, a read-only replay, and live steering for engineers.
 */
export function CampaignsPage() {
  // Read once: the page remounts on every navigation, and openCampaign() always navigates here.
  const intent = useAppStore((state) => state.campaignNavIntent);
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
        <Select
          ariaLabel="Outcome"
          value={outcome}
          onChange={(val) => setOutcome(val as CampaignStatusDto | 'all')}
          options={[
            { value: 'all', label: 'All outcomes' },
            ...CAMPAIGN_STATUSES.map((status) => ({
              value: status,
              label: status.replace(/_/g, ' '),
            })),
          ]}
        />
        <input
          aria-label="Search campaigns"
          className="af-capsule-input"
          placeholder="Campaign, target or system"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {targetFilter && <span className="text-zinc-500">target {targetFilter}</span>}
      </div>

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,17rem)_minmax(0,1fr)]">
        <ul className="af-island max-h-[calc(100vh-12rem)] space-y-0.5 overflow-y-auto p-1.5" aria-label="Campaigns">
          {visible.map((c) => {
            const status = campaignStatusText(c);
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setSelectedId(c.id)}
                  aria-current={selectedId === c.id}
                  className={cn(
                    'w-full rounded-lg px-3 py-2 text-left transition-colors duration-100',
                    selectedId === c.id ? 'bg-[#1b1b23]' : 'hover:bg-[#15151b]',
                  )}
                >
                  <span className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-[0.75rem] text-zinc-100">{campaignScopeLabel(c)}</span>
                    <span className={cn('shrink-0 text-[0.6875rem]', status.className)}>{status.label}</span>
                  </span>
                  <span className="mt-0.5 block truncate text-[0.6875rem] tabular-nums text-zinc-500">
                    {campaignOriginLabel(c)} · {new Date(c.createdAt).toLocaleString()}
                  </span>
                </button>
              </li>
            );
          })}
          {visible.length === 0 && (
            <li className="flex items-center gap-2 p-3 text-[0.75rem] text-zinc-500">
              <Crosshair className="h-3.5 w-3.5" /> No campaigns yet. Start an audit from Signal Sources.
            </li>
          )}
        </ul>

        {selectedId ? (
          <CampaignDetail key={selectedId} campaignId={selectedId} onChanged={() => void load()} />
        ) : (
          <div className="af-island p-6 text-[0.75rem] text-zinc-500">Select a campaign.</div>
        )}
      </div>
    </div>
  );
}
