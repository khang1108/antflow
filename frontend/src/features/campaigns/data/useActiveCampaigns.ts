import { useEffect, useState } from 'react';
import { ACTIVE_CAMPAIGN_STATUSES, campaignsApi, type CampaignDto } from '@/shared/api/campaignsApi';

const POLL_MS = 15_000;

export type ActiveCampaignsState =
  | { status: 'loading' }
  | { status: 'ready'; campaigns: readonly CampaignDto[] }
  | { status: 'error' };

/**
 * The org's running campaigns, newest first, from one `GET /security/campaigns` call every 15 s.
 * The tick is skipped while the browser tab is hidden and runs once when it becomes visible again.
 */
export function useActiveCampaigns(): ActiveCampaignsState {
  const [state, setState] = useState<ActiveCampaignsState>({ status: 'loading' });
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await campaignsApi.listAllCampaigns({ limit: 50 });
        if (!cancelled) {
          setState({ status: 'ready', campaigns: res.campaigns.filter((c) => ACTIVE_CAMPAIGN_STATUSES.includes(c.status)) });
        }
      } catch {
        if (!cancelled) setState({ status: 'error' });
      }
    };
    const tick = () => {
      if (document.visibilityState !== 'hidden') void load();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') void load();
    };
    void load();
    const timer = window.setInterval(tick, POLL_MS);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);
  return state;
}
