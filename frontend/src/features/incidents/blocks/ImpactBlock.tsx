import type { IncidentDetail } from '@contracts/index';
import { Network } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { useWorkforceStore } from '@/store/useWorkforceStore';

interface ImpactBlockProps {
  detail: IncidentDetail;
}

export function ImpactBlock({ detail }: ImpactBlockProps) {
  const { incident, impactBlock, cveBlock } = detail;
  const { exposure, huntSummary, tt77SeverityRef } = impactBlock;
  const openKnowledgeGraph = useWorkforceStore((s) => s.openKnowledgeGraph);

  const handleInspectGraph = () => {
    const pkg = cveBlock.digest?.package;
    const sym = cveBlock.digest?.symbolsVerified
      ? cveBlock.digest.vulnerableSymbols[0]
      : undefined;
    openKnowledgeGraph({
      level: 'service',
      targetId: incident.targetId,
      lens: pkg ? 'cve_reachability' : 'attack_surface',
      incidentId: incident.id,
      ...(pkg ? { cvePackage: pkg } : {}),
      ...(sym ? { cveSymbol: sym } : {}),
    });
  };

  return (
    <section className="flex h-full flex-col justify-between gap-4 rounded-lg border border-zinc-800 bg-[#111114] p-4">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
          <h2 className="text-xs font-semibold text-zinc-100">Impact & Exposure</h2>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[0.75rem] text-zinc-400">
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
            <dt className="text-[0.75rem] text-zinc-500">Target & Version</dt>
            <dd className="mt-1 font-mono font-medium text-zinc-100">{incident.targetId}</dd>
            <dd className="mt-0.5 font-mono text-[0.75rem] text-zinc-500">
              {exposure ? `${exposure.resolvedVersion} · ${exposure.lockfilePath}` : 'Not assessed yet'}
            </dd>
          </div>

          <div>
            <dt className="text-[0.75rem] text-zinc-500">Reachable Endpoints</dt>
            <dd className="mt-1 text-base font-semibold text-zinc-100 tabular-nums">
              {exposure ? exposure.reachablePaths.length : 0}
            </dd>
            <dd className="mt-0.5 text-[0.75rem] text-zinc-400">
              {exposure && exposure.businessFunctions.length > 0
                ? exposure.businessFunctions.join(', ')
                : 'No business functions mapped'}
            </dd>
          </div>
        </dl>
      </div>

      <div className="space-y-2 border-t border-zinc-800/70 pt-3 text-xs">
        <div className="flex items-center justify-between">
          <span className="text-zinc-500">Exposure Window</span>
          <span className="font-mono text-[0.75rem] text-zinc-300">
            {exposure?.exposureSince
              ? `Since ${new Date(exposure.exposureSince).toLocaleDateString()}`
              : 'Unknown'}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-zinc-500">Historical Hunt</span>
          <span className="font-mono text-[0.75rem] text-zinc-300 tabular-nums">
            {huntSummary.status} · {huntSummary.matchCount} matches
          </span>
        </div>
      </div>
    </section>
  );
}
