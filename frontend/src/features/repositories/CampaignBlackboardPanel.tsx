import { useCallback, useEffect, useState } from 'react';
import { Crosshair, RefreshCw } from 'lucide-react';
import { campaignsApi, type CampaignDetailDto, type CampaignDto } from '@/shared/api/campaignsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';
import { cn } from '@/shared/lib/cn';

const CANDIDATE_STATUS: Record<string, string> = {
  submitted: 'pending',
  confirmed: 'confirmed',
  rejected: 'rejected',
  needs_more_evidence: 'review',
};

/**
 * Read-only view of a red-team campaign: playbook coverage (the mandatory-coverage rule), what the
 * agents wrote on the shared blackboard, and every candidate with the Arbiter's verdict. Exploit
 * requests are not shown; they stay server-side.
 */
export function CampaignBlackboardPanel({ targetId }: { targetId: string }) {
  const [campaigns, setCampaigns] = useState<CampaignDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CampaignDetailDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadList = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await campaignsApi.listCampaigns(targetId);
      setCampaigns(res.campaigns);
      setSelectedId((prev) => prev ?? res.campaigns[0]?.id ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load campaigns');
    } finally {
      setLoading(false);
    }
  }, [targetId]);

  useEffect(() => {
    let cancelled = false;
    campaignsApi
      .listCampaigns(targetId)
      .then((res) => {
        if (cancelled) return;
        setCampaigns(res.campaigns);
        setSelectedId((prev) => prev ?? res.campaigns[0]?.id ?? null);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load campaigns');
      });
    return () => {
      cancelled = true;
    };
  }, [targetId]);

  useEffect(() => {
    if (!selectedId) return;
    let cancelled = false;
    campaignsApi
      .getCampaign(selectedId)
      .then((res) => {
        if (!cancelled) setDetail(res);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load campaign');
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  return (
    <section className="af-subcard mt-4 space-y-3 p-4" data-testid="campaign-blackboard-panel">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
          <Crosshair className="h-3.5 w-3.5 text-zinc-400" />
          <span>Red-team campaigns</span>
        </div>
        <Button type="button" size="xs" variant="ghost" disabled={loading} onClick={() => void loadList()}>
          <RefreshCw className={cn('h-3 w-3', loading && 'animate-spin')} /> Refresh
        </Button>
      </div>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {campaigns.length === 0 && !loading && (
        <p className="text-[0.75rem] text-zinc-600">No campaigns yet. Start a security audit to run one.</p>
      )}

      {campaigns.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {campaigns.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setSelectedId(c.id)}
              className={cn(
                'rounded-full border px-3 py-1 font-mono text-[0.6875rem]',
                c.id === selectedId ? 'border-zinc-300 text-zinc-100' : 'border-[#282830] text-zinc-500 hover:border-zinc-500',
              )}
            >
              {new Date(c.createdAt).toLocaleString()} · {c.kind}
            </button>
          ))}
        </div>
      )}

      {detail && detail.campaign.id === selectedId && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2 text-[0.75rem] text-zinc-400">
            <StatusPill status={detail.campaign.status} />
            <span className="tabular-nums">
              budget {detail.campaign.budgetStepsUsed}/{detail.campaign.budgetStepsMax} steps
            </span>
          </div>

          <div>
            <h4 className="mb-1 text-[0.6875rem] font-semibold uppercase tracking-wide text-zinc-500">Playbook coverage</h4>
            <ul className="space-y-0.5 font-mono text-[0.6875rem] text-zinc-400">
              {detail.campaign.playbookRuns.map((run) => (
                <li key={run.playbookId}>
                  <span className={run.status === 'done' ? 'text-emerald-300' : 'text-amber-300'}>●</span> {run.playbookId} v
                  {run.playbookVersion} · {run.status} · {run.cellsRun}/{run.cellsGenerated} cells
                </li>
              ))}
              {detail.campaign.playbookRuns.length === 0 && <li className="text-zinc-600">No applicable playbook recorded.</li>}
            </ul>
          </div>

          <div>
            <h4 className="mb-1 text-[0.6875rem] font-semibold uppercase tracking-wide text-zinc-500">
              Candidates ({detail.candidates.length})
            </h4>
            <ul className="space-y-1.5">
              {detail.candidates.map((c) => (
                <li key={c.id} className="rounded-xl border border-[#26262f] bg-[#14141a] p-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs text-zinc-100">{c.title}</span>
                    <StatusPill status={CANDIDATE_STATUS[c.status] ?? c.status} />
                  </div>
                  <p className="mt-0.5 font-mono text-[0.6875rem] text-zinc-500">
                    {c.vulnClass} · {c.severity} · {c.playbookId} · by {c.submittedByAgent}
                    {c.incidentId && ` · ${c.incidentId}`}
                  </p>
                  {c.rejectionReason && <p className="mt-1 text-[0.6875rem] text-rose-300/80">Arbiter: {c.rejectionReason}</p>}
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h4 className="mb-1 text-[0.6875rem] font-semibold uppercase tracking-wide text-zinc-500">
              Blackboard ({detail.entries.length})
            </h4>
            <ul className="max-h-64 space-y-1 overflow-auto text-[0.6875rem]">
              {detail.entries.map((e) => (
                <li key={e.id} className="text-zinc-400">
                  <span className="font-mono text-zinc-600">{e.kind}</span>{' '}
                  <span className="text-zinc-300">{e.authorAgent}</span>
                  {e.relatedPlaybookId && <span className="text-zinc-600"> [{e.relatedPlaybookId}]</span>}: {e.body}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}
