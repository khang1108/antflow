import { useEffect, useState } from 'react';
import { campaignReadApi } from './campaignApi';
import type { CampaignDetailRead, CampaignIndex } from '../model/campaignReadModel';
import { isActiveCampaign } from '../model/redTeamView';

export interface ReadState<T> {
  data: T | null;
  loading: boolean;
  error: string | null;
  fetchedAt: string | null;
}
const initial = { data: null, loading: true, error: null, fetchedAt: null };
type ScopedReadState<T> = ReadState<T> & { scope: string };

// Only one request per hook is in flight. Cleanup aborts transport and suppresses late results.
export function useCampaignIndex(orgId: string, refreshKey = 0) {
  const [state, setState] = useState<ScopedReadState<CampaignIndex>>({ ...initial, scope: orgId });
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      timer = setTimeout(() => {
        if (document.visibilityState === 'hidden') schedule();
        else void read();
      }, 15_000);
    }
    async function read() {
      let hasActive = false;
      try {
        const data = await campaignReadApi.list(orgId, controller.signal);
        hasActive = data.campaigns.some(isActiveCampaign);
        if (!controller.signal.aborted) setState({ data, scope: orgId, loading: false, error: null, fetchedAt: new Date().toISOString() });
      } catch {
        if (!controller.signal.aborted) setState((previous) => ({ ...(previous.scope === orgId ? previous : initial), scope: orgId, loading: false, error: 'Campaign data is unavailable. The connected backend may not support Red Team v2, or the request failed.' }));
      }
      if (hasActive && !controller.signal.aborted) schedule();
    }
    void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [orgId, refreshKey]);
  return state.scope === orgId ? state : initial;
}

export function useCampaignDetail(orgId: string, campaignId: string, refreshKey = 0) {
  const scope = `${orgId}:${campaignId}`;
  const [state, setState] = useState<ScopedReadState<CampaignDetailRead>>({ ...initial, scope });
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function read() {
      let poll = true;
      try {
        const data = await campaignReadApi.detail(orgId, campaignId, controller.signal);
        poll = isActiveCampaign(data.campaign);
        if (!controller.signal.aborted) setState({ data, scope, loading: false, error: null, fetchedAt: new Date().toISOString() });
      } catch {
        if (!controller.signal.aborted) setState((previous) => ({ ...(previous.scope === scope ? previous : initial), scope, loading: false, error: 'Could not refresh this campaign. Any displayed records are from the last successful read.' }));
      }
      if (poll && !controller.signal.aborted) timer = setTimeout(() => { void read(); }, 5_000);
    }
    void read();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [orgId, campaignId, scope, refreshKey]);
  // A changed ID or organization cannot expose a previous snapshot while loading.
  return state.scope === scope ? state : initial;
}
