import {
  campaignsApi,
  type CampaignDetailDto
} from '@/shared/api/campaignsApi';
import { Button } from '@/shared/ui/Button';
import { StatusPill } from '@/shared/ui/StatusPill';
import { Pause, Play, Send, Square } from 'lucide-react';
import { formatTokens, formatUsd } from '../useEngineerRole';
import { Section } from './CampaignSection';

export function CampaignControls({
  campaign,
  totalTokens,
  totalUsd,
  isEngineer,
  active,
  busy,
  act,
  hint,
  setHint,
}: {
  campaign: CampaignDetailDto['campaign'];
  totalTokens: number;
  totalUsd: number | null;
  isEngineer: boolean;
  active: boolean;
  busy: boolean;
  act: (fn: () => Promise<unknown>) => Promise<void>;
  hint: string;
  setHint: (hint: string) => void;
}) {
  return (
    <Section title="Campaign">
      <div className="flex flex-wrap items-center gap-2 text-[0.75rem] text-zinc-400">
        <StatusPill status={campaign.status} />
        {campaign.control !== 'run' && <StatusPill status={campaign.control === 'paused' ? 'paused' : 'aborted'} />}
        <span>{campaign.kind}</span>
        <span className="font-mono text-zinc-500">{campaign.id}</span>
        <span>
          steps {campaign.budgetStepsUsed}/{campaign.budgetStepsMax}
        </span>
        <span>
          {formatTokens(totalTokens)} tokens · {formatUsd(totalUsd)}
        </span>
      </div>
      <ul className="flex flex-wrap gap-1.5 text-[0.6875rem]">
        {(campaign.members.length > 0 ? campaign.members : [{ targetId: campaign.targetId, displayName: campaign.targetId, exposure: 'public' as const, commitSha: null }]).map(
          (m, index) => (
            <li key={m.targetId} className="rounded-full border border-[#26262f] px-2.5 py-0.5 text-zinc-300">
              {index === 0 && <span className="text-zinc-500">entry · </span>}
              {m.displayName} <span className="text-zinc-500">({m.exposure})</span>
              {m.commitSha && <span className="ml-1 font-mono text-zinc-600">{m.commitSha.slice(0, 8)}</span>}
            </li>
          ),
        )}
      </ul>

      {isEngineer && active && (
        <div className="space-y-2 border-t border-dashed border-[#26262f] pt-2" data-testid="campaign-steering">
          <div className="flex flex-wrap gap-1.5">
            {campaign.control === 'paused' ? (
              <Button size="xs" variant="secondary" disabled={busy} onClick={() => void act(() => campaignsApi.steerCampaign(campaign.id, 'resume'))}>
                <Play className="h-3 w-3" /> Resume
              </Button>
            ) : (
              <Button
                size="xs"
                variant="secondary"
                disabled={busy || campaign.control === 'stop_requested'}
                onClick={() => void act(() => campaignsApi.steerCampaign(campaign.id, 'pause'))}
              >
                <Pause className="h-3 w-3" /> Pause
              </Button>
            )}
            <Button
              size="xs"
              variant="danger"
              disabled={busy || campaign.control === 'stop_requested'}
              onClick={() => void act(() => campaignsApi.steerCampaign(campaign.id, 'stop'))}
            >
              <Square className="h-3 w-3" /> Stop campaign
            </Button>
          </div>
          <div className="flex gap-2">
            <input
              className="af-capsule-input w-full"
              placeholder="Hint for red-lead, e.g. “the refund route trusts a header from the gateway”"
              maxLength={2000}
              value={hint}
              onChange={(e) => setHint(e.target.value)}
            />
            <Button
              size="sm"
              variant="secondary"
              disabled={busy || hint.trim().length === 0}
              onClick={() =>
                void act(async () => {
                  await campaignsApi.addHint(campaign.id, hint.trim());
                  setHint('');
                })
              }
            >
              <Send className="h-3 w-3" /> Send
            </Button>
          </div>
          <p className="text-[0.6875rem] text-zinc-600">Hints are guidance only (never widen scope or bypass RoE). Stopping a campaign skips judging.</p>
        </div>
      )}
    </Section>
  );
}
