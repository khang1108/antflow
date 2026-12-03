import { useState } from 'react';
import { campaignsApi, type CampaignDetailDto } from '@/shared/api/campaignsApi';
import { Button } from '@/shared/ui/Button';
import { cn } from '@/shared/lib/cn';
import { formatDuration } from '../../model/campaignTrace';
import { formatTokens, formatUsd } from '../../useEngineerRole';
import { campaignOriginLabel, campaignScopeLabel, campaignStatusText } from './campaignStatusText';

/** Two quiet lines: what is attacked and how far along, then cost and live steering. */
export function TraceHeader({
  detail,
  active,
  isEngineer,
  busy,
  act,
  now,
}: {
  detail: CampaignDetailDto;
  active: boolean;
  isEngineer: boolean;
  busy: boolean;
  act: (fn: () => Promise<unknown>) => Promise<void>;
  now: number;
}) {
  const { campaign, agentRuns } = detail;
  const [hint, setHint] = useState('');
  const status = campaignStatusText(campaign);
  const totalUsd = agentRuns.some((run) => run.estimatedUsd !== null) ? agentRuns.reduce((sum, run) => sum + (run.estimatedUsd ?? 0), 0) : null;
  const totalTokens = agentRuns.reduce((sum, run) => sum + run.inputTokens + run.outputTokens, 0);
  const elapsed = (campaign.closedAt ? Date.parse(campaign.closedAt) : now) - Date.parse(campaign.createdAt);
  const steering = isEngineer && active;

  return (
    <header className="space-y-3 border-b border-[#202028] px-4 py-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="min-w-0 truncate text-sm font-medium text-zinc-50">{campaignScopeLabel(campaign)}</h2>
        <p className="text-[0.75rem] text-zinc-500">
          <span className={cn(status.className, status.label === 'running' && 'trace-breathe')}>{status.label}</span>
          <span className="tabular-nums">
            {' '}· {campaign.budgetStepsUsed} / {campaign.budgetStepsMax} steps
          </span>
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <p className="text-[0.75rem] tabular-nums text-zinc-500">
          {campaignOriginLabel(campaign)} · {formatDuration(elapsed)} · {formatTokens(totalTokens)} tokens · {formatUsd(totalUsd)}
          <span className="ml-2 font-mono text-[0.6875rem] text-zinc-600">{campaign.id}</span>
        </p>
        {steering && (
          <div className="flex items-center gap-1" data-testid="campaign-steering">
            {campaign.control === 'paused' ? (
              <Button size="xs" variant="ghost" disabled={busy} onClick={() => void act(() => campaignsApi.steerCampaign(campaign.id, 'resume'))}>
                Resume
              </Button>
            ) : (
              <Button
                size="xs"
                variant="ghost"
                disabled={busy || campaign.control === 'stop_requested'}
                onClick={() => void act(() => campaignsApi.steerCampaign(campaign.id, 'pause'))}
              >
                Pause
              </Button>
            )}
            <Button
              size="xs"
              variant="ghost"
              className="hover:text-rose-300"
              disabled={busy || campaign.control === 'stop_requested'}
              title="Stopping a campaign skips judging"
              onClick={() => void act(() => campaignsApi.steerCampaign(campaign.id, 'stop'))}
            >
              Stop
            </Button>
          </div>
        )}
      </div>
      {steering && (
        <form
          className="flex gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            if (hint.trim().length === 0) return;
            void act(async () => {
              await campaignsApi.addHint(campaign.id, hint.trim());
              setHint('');
            });
          }}
        >
          <input
            aria-label="Hint for red-lead"
            className="af-capsule-input w-full"
            placeholder="Hint for red-lead (guidance only, never widens scope)"
            maxLength={2000}
            value={hint}
            onChange={(event) => setHint(event.target.value)}
          />
          <Button type="submit" size="sm" variant="secondary" disabled={busy || hint.trim().length === 0}>
            Send
          </Button>
        </form>
      )}
    </header>
  );
}
