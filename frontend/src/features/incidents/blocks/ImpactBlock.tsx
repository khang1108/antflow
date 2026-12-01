import type { IncidentDetail } from '@contracts/index';
import { Network } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { deriveIncidentGraphIntent } from './impactGraphIntent';

interface ImpactBlockProps {
  detail: IncidentDetail;
}

export function ImpactBlock({ detail }: ImpactBlockProps) {
  const { incident, impactBlock, evidenceBlock } = detail;
  const { exposure, hypothesis, huntSummary, tt77SeverityRef } = impactBlock;
  const openKnowledgeGraph = useWorkforceStore((s) => s.openKnowledgeGraph);

  const handleInspectGraph = () => {
    openKnowledgeGraph(deriveIncidentGraphIntent(detail));
  };

  const reachableCount = exposure
    ? exposure.reachablePaths.length
    : evidenceBlock.reachablePaths.length > 0
      ? evidenceBlock.reachablePaths.length
      : (hypothesis?.entrypoints.length ?? 0);

  return (
    <section className="af-island flex h-full flex-col justify-between gap-4 p-5">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
          <h2 className="text-xs font-semibold text-zinc-100">Impact & Exposure</h2>
          <div className="flex items-center gap-2">
            <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.72rem] text-zinc-400">
              TT-77: <span className="text-zinc-200">{tt77SeverityRef ?? incident.severity ?? '—'}</span>
            </span>
            <Button
              size="xs"
              variant="secondary"
              data-testid="inspect-in-knowledge-graph"
              onClick={handleInspectGraph}
            >
              <Network className="h-3 w-3 text-[#fb923c]" />
              Inspect Graph
            </Button>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-4 text-xs">
          <div>
            <dt className="text-[0.75rem] text-zinc-400">
              {!exposure && hypothesis ? 'Target & Files' : 'Target & Version'}
            </dt>
            <dd className="mt-1 font-mono font-medium text-zinc-100">{incident.targetId}</dd>
            <dd className="mt-0.5 break-all font-mono text-[0.75rem] text-zinc-400">
              {exposure
                ? `${exposure.resolvedVersion} · ${exposure.lockfilePath}`
                : hypothesis
                  ? hypothesis.affectedFiles.join(', ')
                  : 'Not assessed yet'}
            </dd>
          </div>

          <div>
            <dt className="text-[0.75rem] text-zinc-400">Reachable Endpoints</dt>
            <dd className="mt-1 text-base font-semibold text-zinc-100 tabular-nums">
              {reachableCount}
            </dd>
            <dd className="mt-0.5 text-[0.75rem] text-zinc-400">
              {exposure && exposure.businessFunctions.length > 0
                ? exposure.businessFunctions.join(', ')
                : hypothesis && hypothesis.entrypoints.length > 0
                  ? hypothesis.entrypoints.map((e) => e.methodOrAction).join(', ')
                  : 'No business functions mapped'}
            </dd>
          </div>
        </dl>
      </div>

      <div className="space-y-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-zinc-400">Exposure Window</span>
          <span className="font-mono text-[0.75rem] text-zinc-300">
            {exposure?.exposureSince
              ? `Since ${new Date(exposure.exposureSince).toLocaleDateString()}`
              : 'Unknown'}
          </span>
        </div>
        <div className="space-y-0.5" data-testid="hunt-summary">
          <div className="flex items-center justify-between">
            <span className="text-zinc-400">Historical Hunt</span>
            <span className="font-mono text-[0.75rem] text-zinc-300 tabular-nums">
              {huntSummary.status} · {huntSummary.matchCount} matches
            </span>
          </div>
          {(huntSummary.firstSeenAt || huntSummary.lastSeenAt) && (
            <div className="text-right font-mono text-[0.6875rem] text-zinc-400 tabular-nums">
              First seen {huntSummary.firstSeenAt ? new Date(huntSummary.firstSeenAt).toLocaleString() : '—'} · Last seen{' '}
              {huntSummary.lastSeenAt ? new Date(huntSummary.lastSeenAt).toLocaleString() : '—'}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
