import {
  AGENT_TEAM_LABELS,
  type CampaignAgentRunDto
} from '@/shared/api/campaignsApi';
import { StopCircle } from 'lucide-react';
import { formatTokens, formatUsd } from '../useEngineerRole';

export function AgentRows({
  runs,
  stopped = [],
  onStop,
  busy = false,
}: {
  runs: CampaignAgentRunDto[];
  stopped?: string[];
  onStop?: (agent: string) => void;
  busy?: boolean;
}) {
  return (
    <ul className="space-y-1">
      {runs.map((r) => (
        <li key={r.id} className="rounded-xl border border-[#26262f] px-2.5 py-1.5 text-[0.6875rem] text-zinc-400">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              <span className="font-mono text-zinc-100">{r.agent}</span>
              {r.playbookId && <span className="text-zinc-500"> · {r.playbookId}</span>}
              <span className="text-zinc-500"> · {AGENT_TEAM_LABELS[r.team] ?? r.team}</span>
            </span>
            <span className="flex items-center gap-2">
              <span className="font-mono">{r.modelId}</span>
              {r.effort && <span>{r.effort}</span>}
              <span>{r.steps} steps</span>
              <span>{formatTokens(r.inputTokens + r.outputTokens)} tok</span>
              <span>{formatUsd(r.estimatedUsd)}</span>
              {onStop && !stopped.includes(r.agent) && (
                <button
                  type="button"
                  className="text-rose-300/80 hover:text-rose-300"
                  disabled={busy}
                  onClick={() => onStop(r.agent)}
                  aria-label={`Stop ${r.agent}`}
                  title={`Stop every further run of ${r.agent} in this campaign`}
                >
                  <StopCircle className="h-3.5 w-3.5" />
                </button>
              )}
            </span>
          </div>
          {r.finishedAt === null && <p className="mt-0.5 text-sky-300/80">running</p>}
          {(r.stopReason || r.summary) && (
            <p className="mt-0.5 break-words text-zinc-500">
              {r.stopReason && <span className="text-zinc-400">{r.stopReason}</span>}
              {r.stopReason && r.summary && ' — '}
              {r.summary}
            </p>
          )}
        </li>
      ))}
    </ul>
  );
}
