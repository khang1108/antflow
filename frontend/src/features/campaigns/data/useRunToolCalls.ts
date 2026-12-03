import { useEffect, useState } from 'react';
import { campaignsApi, type CampaignToolCallDto } from '@/shared/api/campaignsApi';

const POLL_MS = 4000;

export type RunToolCallsState =
  | { status: 'loading' }
  | { status: 'ready'; calls: readonly CampaignToolCallDto[] }
  | { status: 'error' };

/** The tool calls of one agent run, re-fetched every 4 s while the run is still open. */
export function useRunToolCalls(campaignId: string, runId: string, open: boolean): RunToolCallsState {
  const [state, setState] = useState<{ key: string; value: RunToolCallsState }>({ key: '', value: { status: 'loading' } });
  const key = `${campaignId}:${runId}`;
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await campaignsApi.listToolCalls(campaignId, runId);
        if (!cancelled) setState({ key, value: { status: 'ready', calls: res.toolCalls } });
      } catch {
        if (!cancelled) setState((prev) => (prev.key === key && prev.value.status === 'ready' ? prev : { key, value: { status: 'error' } }));
      }
    };
    void load();
    const timer = open ? window.setInterval(() => void load(), POLL_MS) : undefined;
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [campaignId, runId, open, key]);
  // A previous run's calls never show under a newly selected run.
  return state.key === key ? state.value : { status: 'loading' };
}
