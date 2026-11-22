import { Activity, Clock, Crosshair } from 'lucide-react';
import type { IncidentDetail } from '@contracts/index';

interface ImpactBlockProps {
  detail: IncidentDetail;
}

export function ImpactBlock({ detail }: ImpactBlockProps) {
  const { incident, impactBlock } = detail;
  const { exposure, huntSummary, tt77SeverityRef } = impactBlock;

  return (
    <section className="flex h-full flex-col justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#0c1424]/90 p-5 shadow-lg shadow-black/20">
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500/10 ring-1 ring-amber-500/25">
              <Crosshair className="h-4 w-4 text-amber-400" />
            </div>
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-white">
                Impact & Exposure
              </h2>
              <p className="text-[11px] text-slate-400">Lockfile, reachability & TT-77</p>
            </div>
          </div>
          <span className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[11px] font-medium text-amber-300">
            TT-77: {tt77SeverityRef ?? incident.severity ?? '—'}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-white/[0.06] bg-[#080e1a]/80 p-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Target & Version
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-white">
              {incident.targetId}
            </div>
            <div className="mt-1 font-mono text-[11px] text-slate-400">
              {exposure ? `${exposure.resolvedVersion} · ${exposure.lockfilePath}` : 'Not assessed yet'}
            </div>
          </div>

          <div className="rounded-xl border border-white/[0.06] bg-[#080e1a]/80 p-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Reachable Endpoints
            </div>
            <div className="mt-1 text-lg font-semibold tabular-nums text-white">
              {exposure ? exposure.reachablePaths.length : 0}
            </div>
            <div className="mt-1 flex flex-wrap gap-1">
              {exposure && exposure.businessFunctions.length > 0 ? (
                exposure.businessFunctions.map((fn) => (
                  <span
                    key={fn}
                    className="rounded bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-slate-300"
                  >
                    {fn}
                  </span>
                ))
              ) : (
                <span className="text-[11px] text-slate-400">No business functions mapped</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-[#080e1a]/80 px-3.5 py-2.5 text-xs">
          <span className="flex items-center gap-2 text-slate-400">
            <Clock className="h-3.5 w-3.5" />
            Exposure Window
          </span>
          <span className="font-mono text-[11px] text-slate-200">
            {exposure?.exposureSince
              ? `Since ${new Date(exposure.exposureSince).toLocaleDateString()}`
              : 'Unknown'}
          </span>
        </div>
      </div>

      <div className="flex items-center justify-between rounded-xl border border-white/[0.06] bg-white/[0.02] px-3.5 py-2.5 text-xs">
        <span className="flex items-center gap-2 font-medium text-slate-300">
          <Activity className="h-3.5 w-3.5 text-slate-400" />
          Historical Hunt
        </span>
        <span className="font-mono text-[11px] text-slate-300">
          {huntSummary.status} · {huntSummary.matchCount} matches
        </span>
      </div>
    </section>
  );
}
