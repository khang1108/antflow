import { useCallback, useEffect, useState } from 'react';
import { ACTIVE_CAMPAIGN_STATUSES, campaignsApi, type CampaignDetailDto } from '@/shared/api/campaignsApi';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { CampaignTrace } from './components/trace/CampaignTrace';
import { TraceHeader } from './components/trace/TraceHeader';
import { errorMessage, useEngineerRole } from './useEngineerRole';

const POLL_MS = 4000;

/**
 * Design §3, §10: one campaign as a trace. The agent tree under red-lead with each candidate and
 * arbiter-judge session nested under it, a read-only replay, the shared board, and live steering
 * for engineers.
 */
export function CampaignDetail({ campaignId, onChanged }: { campaignId: string; onChanged: () => void }) {
  const isEngineer = useEngineerRole();
  const [detail, setDetail] = useState<CampaignDetailDto | null>(null);
  /** Wall clock of the last load: open runs and the campaign's elapsed time are measured up to it. */
  const [now, setNow] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const next = await campaignsApi.getCampaign(campaignId);
      setDetail(next);
      setNow(Date.now());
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

  if (!detail) {
    return <div className="af-island p-6 text-[0.75rem] text-zinc-500">{error ?? 'Loading campaign…'}</div>;
  }
  return (
    <div className="af-island flex h-[calc(100vh-12rem)] min-h-[34rem] flex-col overflow-hidden" data-testid="campaign-detail">
      <TraceHeader detail={detail} active={active} isEngineer={isEngineer} busy={busy} act={act} now={now} />
      {error && (
        <div className="px-4 pt-3">
          <InlineAlert tone="danger">{error}</InlineAlert>
        </div>
      )}
      <CampaignTrace key={detail.campaign.id} detail={detail} active={active} isEngineer={isEngineer} busy={busy} act={act} now={now} />
    </div>
  );
}
