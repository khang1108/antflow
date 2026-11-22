import { Activity, Crosshair } from 'lucide-react';
import type { IncidentDetail } from '@contracts/index';

interface ImpactBlockProps {
  detail: IncidentDetail;
}

export function ImpactBlock({ detail }: ImpactBlockProps) {
  const { incident, impactBlock } = detail;
  const { exposure, huntSummary, tt77SeverityRef } = impactBlock;

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#0d1526] p-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          <Crosshair className="h-4 w-4 text-amber-400" />
          2. Impact & Exposure
        </h2>
        <span className="rounded border border-white/10 bg-white/5 px-2 py-0.5 text-[11px] text-slate-300">
          TT-77: {tt77SeverityRef ?? incident.severity ?? '—'}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg border border-white/5 bg-[#080e1a] p-2.5">
          <div className="text-[11px] text-slate-400">Target & Resolved Version</div>
          <div className="mt-0.5 font-mono text-white">{incident.targetId}</div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {exposure ? `${exposure.resolvedVersion} (${exposure.lockfilePath})` : 'Not assessed yet'}
          </div>
        </div>

        <div className="rounded-lg border border-white/5 bg-[#080e1a] p-2.5">
          <div className="text-[11px] text-slate-400">Reachable Endpoints</div>
          <div className="mt-0.5 text-sm font-semibold text-white">
            {exposure ? exposure.reachablePaths.length : 0}
          </div>
          <div className="mt-0.5 truncate text-[11px] text-slate-400">
            {exposure && exposure.businessFunctions.length > 0
              ? exposure.businessFunctions.join(', ')
              : 'No business functions mapped'}
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between rounded-lg border border-white/5 bg-[#080e1a] px-3 py-2 text-xs">
        <span className="flex items-center gap-1.5 text-slate-300">
          <Activity className="h-3.5 w-3.5 text-slate-400" />
          Historical Hunt
        </span>
        <span className="text-[11px] text-slate-300">
          {huntSummary.status} · {huntSummary.matchCount} matches
        </span>
      </div>
    </section>
  );
}
