import { formatRunOptionLabel } from '@/features/watchdog/model/auditRuns';
import { type AuditRunDto } from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import { StatusPill } from '@/shared/ui/StatusPill';
import type { CampaignNavIntent } from '@/store/useAppStore';
import { ScanSearch } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface AuditRunHeaderProps {
  run: AuditRunDto;
  openCampaign: (intent: CampaignNavIntent) => void;
  recentRuns: AuditRunDto[];
  setSelectedOverride: Dispatch<SetStateAction<{ forPropId: string | null; runId: string; } | null>>;
  auditRunId: string | null;
  tokens: number;
}

export function AuditRunHeader({
  run,
  openCampaign,
  recentRuns,
  setSelectedOverride,
  auditRunId,
  tokens,
}: AuditRunHeaderProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
      <div className="flex min-w-0 items-center gap-2">
        <ScanSearch className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
        <h2 className="truncate text-xs font-semibold text-zinc-100">
          Code Audit · <span className="font-mono">{run.targetId}</span>
        </h2>
        <StatusPill status={run.status} subtle />
      </div>

      <div className="flex flex-wrap items-center gap-3 font-mono text-[0.6875rem] text-zinc-400">
        <Button size="xs" variant="secondary" onClick={() => openCampaign({ targetId: run.targetId })}>Repository campaigns ↗</Button>
        {recentRuns.length > 0 && (
          <select
            aria-label="Select code audit run"
            value={run.id}
            onChange={(e) =>
              setSelectedOverride({ forPropId: auditRunId, runId: e.target.value })
            }
            className="af-capsule-select h-7 max-w-[18rem] font-mono text-[0.7rem] text-zinc-200"
          >
            {recentRuns.map((item) => (
              <option key={item.id} value={item.id}>
                {formatRunOptionLabel(item)}
              </option>
            ))}
          </select>
        )}
        {run.headCommit && <span title="Audited commit">@{run.headCommit.slice(0, 8)}</span>}
        {run.modelId && <span>{run.modelId}</span>}
        {tokens > 0 && <span className="tabular-nums">{tokens.toLocaleString()} tok</span>}
        {run.estimatedUsd !== null && run.estimatedUsd > 0 && (
          <span className="tabular-nums">${run.estimatedUsd.toFixed(3)}</span>
        )}
      </div>
    </div>
  );
}
