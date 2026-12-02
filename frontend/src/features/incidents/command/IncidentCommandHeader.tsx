import type { IncidentCostResponse } from "@/shared/api/incidentsApi";
import { Button } from '@/shared/ui/Button';
import { StatusPill } from '@/shared/ui/StatusPill';
import type { AppRoute, CampaignNavIntent } from '@/store/useAppStore';
import type { IncidentDetail } from "@contracts/index";
import { ArrowLeft, Play, RefreshCw, XCircle } from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface IncidentCommandHeaderProps {
  setRoute: (route: AppRoute) => void;
  detail: IncidentDetail | undefined;
  status: "received" | "triaging" | "not_affected" | "not_reachable" | "unsupported_runtime" | "exploiting" | "not_exploitable" | "inconclusive" | "contained_remediating" | "rolling_out" | "awaiting_approval" | "pr_opened" | "escalated" | "resolved" | "failed" | "cancelled" | undefined;
  openCampaign: (intent: CampaignNavIntent) => void;
  loadDetail: (id: string) => Promise<void>;
  selectedIncidentId: string;
  loadingDetail: boolean;
  canRerun: boolean;
  handleRerun: () => Promise<void>;
  busyAction: boolean;
  isTerminal: boolean;
  setClosing: Dispatch<SetStateAction<boolean>>;
  visibleCost: IncidentCostResponse | null;
  activeThinking: { role: string; round?: number; } | null | undefined;
}

export function IncidentCommandHeader({
  setRoute,
  detail,
  status,
  openCampaign,
  loadDetail,
  selectedIncidentId,
  loadingDetail,
  canRerun,
  handleRerun,
  busyAction,
  isTerminal,
  setClosing,
  visibleCost,
  activeThinking,
}: IncidentCommandHeaderProps) {
  return (
    <div className="af-island space-y-3 p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-2">
          <button
            type="button"
            onClick={() => setRoute('incidents')}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-input)] bg-[#18181f] px-3 py-1 text-[0.72rem] font-medium text-zinc-300 transition-colors hover:border-zinc-600 hover:text-zinc-100"
          >
            <ArrowLeft className="h-3 w-3" />
            Incidents
          </button>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-[1.35rem] font-semibold tracking-tight text-zinc-100">
              {detail?.incident.title ?? 'Incident Command'}
            </h1>
            {status && <StatusPill status={status} />}
            {detail?.incident.severity && (
              <span className="rounded-full border border-rose-400/25 bg-rose-400/10 px-2.5 py-0.5 font-mono text-[0.7rem] font-semibold uppercase text-rose-300">
                {detail.incident.severity}
              </span>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {detail?.campaignCandidate && (
            <Button variant="secondary" onClick={() => openCampaign({ campaignId: detail.campaignCandidate!.campaignId })}>
              Source Campaign ↗
            </Button>
          )}
          <Button
            variant="secondary"
            onClick={() => void loadDetail(selectedIncidentId)}
            disabled={loadingDetail}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loadingDetail ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          {canRerun && (
            <Button variant="primary" onClick={() => void handleRerun()} disabled={busyAction}>
              <Play className="h-3.5 w-3.5" />
              Re-run
            </Button>
          )}
          {!isTerminal && (
            <Button variant="danger" onClick={() => setClosing((v) => !v)}>
              <XCircle className="h-3.5 w-3.5" />
              Close
            </Button>
          )}
        </div>
      </div>

      {/* Single quiet metadata rail */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-dashed border-[var(--border-subtle-strong)] pt-3 text-[0.75rem] text-zinc-400 tabular-nums">
        <span className="font-mono text-zinc-400">{selectedIncidentId}</span>
        {detail && (
          <>
            <span>
              Target <span className="font-mono text-zinc-300">{detail.incident.targetId}</span>
            </span>
            <span>
              Source <span className="font-mono uppercase text-zinc-300">{detail.incident.source}</span>
            </span>
          </>
        )}
        {visibleCost && (
          <>
            <span>
              Tokens{' '}
              <span className="font-mono text-zinc-300">
                {visibleCost.totals.inputTokens.toLocaleString()} in /{' '}
                {visibleCost.totals.outputTokens.toLocaleString()} out
              </span>
            </span>
            <span>
              Est. Cost{' '}
              <span className="font-mono text-zinc-200">
                ${visibleCost.totals.estimatedUsd.toFixed(4)}
              </span>
            </span>
            <span>
              Sandbox{' '}
              <span className="font-mono text-zinc-300">
                {visibleCost.totals.sandboxRuns} runs · {visibleCost.totals.sandboxMs} ms
              </span>
            </span>
          </>
        )}
        {activeThinking && (
          <span className="inline-flex items-center gap-1.5 text-sky-400">
            <span className="h-1.5 w-1.5 rounded-full bg-sky-400" />
            Active: {activeThinking.role}
            {activeThinking.round !== undefined ? ` · R${activeThinking.round}` : ''}
          </span>
        )}
      </div>
    </div>
  );
}
