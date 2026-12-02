import { useEffect, useMemo, useState } from 'react';
import { useActiveCampaigns } from '@/features/campaigns/data/useActiveCampaigns';
import { campaignsApi } from '@/shared/api/campaignsApi';
import type { LiveCampaignRun } from '../state/dataSource';

export function useOpenCampaignRuns() {
  const activeCampaignsState = useActiveCampaigns();
  const [openCampaignRuns, setOpenCampaignRuns] = useState<LiveCampaignRun[]>([]);

  const activeCampaignIds = useMemo(
    () =>
      activeCampaignsState.status === 'ready'
        ? activeCampaignsState.campaigns.map((c) => c.id)
        : [],
    [activeCampaignsState],
  );
  const activeCampaignKey = activeCampaignIds.join(',');

  useEffect(() => {
    if (!activeCampaignKey) {
      queueMicrotask(() => setOpenCampaignRuns([]));
      return;
    }
    let cancelled = false;
    const loadRuns = async () => {
      const details = await Promise.allSettled(
        activeCampaignKey.split(',').filter(Boolean).map((id) => campaignsApi.getCampaign(id)),
      );
      if (cancelled) return;
      const open: LiveCampaignRun[] = [];
      for (const res of details) {
        if (res.status !== 'fulfilled') continue;
        const { campaign, agentRuns } = res.value;
        for (const run of agentRuns) {
          if (run.finishedAt === null) {
            open.push({ campaignId: campaign.id, targetId: campaign.targetId, run });
          }
        }
      }
      setOpenCampaignRuns(open);
    };
    void loadRuns();
    const timer = window.setInterval(() => void loadRuns(), 4_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [activeCampaignKey]);


  return openCampaignRuns;
}
