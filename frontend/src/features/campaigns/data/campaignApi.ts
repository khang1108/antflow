import { z } from 'zod';
import { httpClient } from '@/shared/auth/authClient';
import type { HttpClient } from '@/shared/api/httpClient';
import { campaignReadSchema, campaignDetailReadSchema, targetSchema, type CampaignDetailRead, type CampaignIndex } from '../model/campaignReadModel';

const base = '/security';
export function createCampaignReadApi(http: HttpClient) {
  return {
    async list(orgId: string, signal?: AbortSignal): Promise<CampaignIndex> {
      if (signal?.aborted) throw new Error('Campaign request cancelled.');
      const [{ targets }, { campaigns }] = await Promise.all([
        http.get<unknown>(`${base}/targets`, { signal }).then((res) => z.object({ targets: z.array(targetSchema) }).parse(res)),
        http.get<unknown>(`${base}/campaigns`, { signal }).then((res) => z.object({ campaigns: z.array(campaignReadSchema) }).parse(res)),
      ]);
      const scopedCampaigns = campaigns.filter((campaign) => campaign.orgId === orgId);
      return {
        targets,
        unavailableTargets: [],
        campaigns: [...new Map(scopedCampaigns.map((campaign) => [campaign.id, campaign])).values()]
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
