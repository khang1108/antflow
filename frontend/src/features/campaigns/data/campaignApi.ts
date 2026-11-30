import { z } from 'zod';
import { httpClient } from '@/shared/auth/authClient';
import type { HttpClient } from '@/shared/api/httpClient';
import { campaignReadSchema, campaignDetailReadSchema, targetSchema, type CampaignDetailRead, type CampaignIndex, type CampaignRead, type CampaignTargetRead } from '../model/campaignReadModel';

const base = '/security';
export function createCampaignReadApi(http: HttpClient) {
  return {
    async list(orgId: string, signal?: AbortSignal): Promise<CampaignIndex> {
      const { targets } = z.object({ targets: z.array(targetSchema) }).parse(
        await http.get<unknown>(`${base}/targets`, { signal }),
      );
      const campaigns: CampaignRead[] = [];
      const unavailableTargets: CampaignTargetRead[] = [];
      // Bounded fan-out; the backend currently exposes only the latest 20 per target.
      for (let start = 0; start < targets.length; start += 4) {
        if (signal?.aborted) throw new Error('Campaign request cancelled.');
        const batch = targets.slice(start, start + 4);
        const results = await Promise.allSettled(batch.map(async (target) => {
          const result = z.object({ campaigns: z.array(campaignReadSchema) }).parse(
            await http.get<unknown>(`${base}/targets/${encodeURIComponent(target.targetId)}/campaigns`, { signal }),
          );
          if (result.campaigns.some((campaign) => campaign.orgId !== orgId || campaign.targetId !== target.targetId)) {
            throw new Error('Campaign response scope mismatch.');
          }
          return result.campaigns;
        }));
        results.forEach((result, index) => {
          if (result.status === 'fulfilled') campaigns.push(...result.value);
          else { const target = batch[index]; if (target) unavailableTargets.push(target); }
        });
      }
      return {
        targets, unavailableTargets,
        campaigns: [...new Map(campaigns.map((campaign) => [campaign.id, campaign])).values()]
          .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)),
      };
    },
    async detail(orgId: string, campaignId: string, signal?: AbortSignal): Promise<CampaignDetailRead> {
      const detail = campaignDetailReadSchema.parse(
        await http.get<unknown>(`${base}/campaigns/${encodeURIComponent(campaignId)}`, { signal }),
      );
      if (detail.campaign.orgId !== orgId || detail.campaign.id !== campaignId) {
        throw new Error('Campaign response scope mismatch.');
      }
      return detail;
    },
  };
}
export const campaignReadApi = createCampaignReadApi(httpClient);
