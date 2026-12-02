import type { AgentTrace } from "@/features/incidents/blocks/agentTrace";
import type { IncidentShieldState } from '@/features/incidents/blocks/useIncidentShield';
import type { CommandTab } from '@/features/incidents/command/incidentCommandState';
import type { IncidentCostResponse, IncidentStreamEvent } from "@/shared/api/incidentsApi";
import { InlineAlert } from '@/shared/ui/InlineAlert';
import type { IncidentDetail } from "@contracts/index";
import { AgentTraceBlock } from "../blocks/AgentTraceBlock";
import { ContainmentBlock } from "../blocks/ContainmentBlock";
import { CveBlock } from "../blocks/CveBlock";
import { EvidenceBlock } from "../blocks/EvidenceBlock";
import { ExposureClock } from "../blocks/ExposureClock";
import { FindingFeedbackBlock } from "../blocks/FindingFeedbackBlock";
import { FindingScopeBlock } from "../blocks/FindingScopeBlock";
import { ImpactBlock } from "../blocks/ImpactBlock";
import { RemediationBlock } from "../blocks/RemediationBlock";
import { RolloutBlock } from "../blocks/RolloutBlock";

interface IncidentCommandContentProps {
  detail: IncidentDetail | undefined;
  loadingDetail: boolean;
  activeTab: CommandTab;
  isTerminal: boolean;
  loadDetail: (id: string) => Promise<void>;
  shield: IncidentShieldState | null;
  reloadShield: () => Promise<void>;
  visibleCost: IncidentCostResponse | null;
  agentTraces: AgentTrace[];
  liveEvents: IncidentStreamEvent[];
}

export function IncidentCommandContent({
  detail,
  loadingDetail,
  activeTab,
  isTerminal,
  loadDetail,
  shield,
  reloadShield,
  visibleCost,
  agentTraces,
  liveEvents,
}: IncidentCommandContentProps) {
  return (
    !detail ? (
      <div className="af-island p-8 text-center text-xs text-zinc-400">
        {loadingDetail ? 'Loading incident command…' : 'Incident detail unavailable.'}
      </div>
    ) : activeTab === 'summary' ? (
      <div className="space-y-4">
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <CveBlock detail={detail} />
          <ImpactBlock detail={detail} />
        </div>
        <FindingScopeBlock detail={detail} />
        <RemediationBlock detail={detail} />
        <FindingFeedbackBlock
          incidentId={detail.incident.id}
          terminal={isTerminal}
          onRecorded={() => void loadDetail(detail.incident.id)}
        />
      </div>
    ) : activeTab === 'shield' ? (
      <div className="space-y-4">
        {shield?.error && <InlineAlert tone="warning">{shield.error}</InlineAlert>}
        <ExposureClock metrics={shield?.metrics ?? null} />
        <ContainmentBlock
          merged={detail.incident.status === 'resolved'}
          actions={shield?.actions ?? []}
          detectionRules={shield?.detectionRules ?? []}
          onChanged={() => void reloadShield()}
        />
        <RolloutBlock rollouts={shield?.rollouts ?? []} onChanged={() => void reloadShield()} />
      </div>
    ) : activeTab === 'evidence' ? (
      <div className="space-y-4">
        <EvidenceBlock detail={detail} />
      </div>
    ) : (
      <div className="space-y-4">
        {visibleCost && visibleCost.byRole.length > 0 && (
          <section className="af-island p-5">
            <h2 className="mb-2.5 text-xs font-semibold text-zinc-200">Cost by role</h2>
            <div className="flex flex-wrap gap-2 font-mono text-[0.75rem] text-zinc-400 tabular-nums">
              {visibleCost.byRole.map((bucket) => (
                <span
                  key={bucket.role}
                  className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-3 py-1"
                >
                  <span className="text-zinc-400">{bucket.role}:</span>{' '}
                  <span className="text-zinc-200">${bucket.estimatedUsd.toFixed(4)}</span>
                </span>
              ))}
            </div>
          </section>
        )}

        <AgentTraceBlock traces={agentTraces} />

        {liveEvents.length > 0 ? (
          <section className="af-island p-5">
            <div className="mb-2.5 text-xs font-semibold text-zinc-200">
              Live SSE Events ({liveEvents.length})
            </div>
            <div className="af-subcard flex max-h-56 flex-col gap-1 overflow-auto p-3.5 font-mono text-[0.75rem] text-zinc-400 tabular-nums">
              {liveEvents.map((ev) => (
                <div key={ev.sequenceNumber}>
                  <span className="text-zinc-400">#{ev.sequenceNumber}</span> · {ev.eventType}
                </div>
              ))}
            </div>
          </section>
        ) : (
          agentTraces.length === 0 && (
            <div className="af-island p-8 text-center text-xs text-zinc-400">
              No agent traces or live stream events recorded yet.
            </div>
          )
        )}
      </div>
    )
  );
}
