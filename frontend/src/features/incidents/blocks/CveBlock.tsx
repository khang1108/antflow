import { ShieldAlert, ShieldOff } from 'lucide-react';
import type { IncidentDetail } from '@contracts/index';

interface CveBlockProps {
  detail: IncidentDetail;
}

export function CveBlock({ detail }: CveBlockProps) {
  const { incident, cveBlock } = detail;
  const { digest, containment } = cveBlock;

  return (
    <section className="flex h-full flex-col justify-between gap-4 rounded-2xl border border-white/[0.08] bg-[#0c1424]/90 p-5 shadow-lg shadow-black/20">
      <div className="flex flex-col gap-4">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-sky-500/10 ring-1 ring-sky-500/25">
              <ShieldAlert className="h-4 w-4 text-sky-400" />
            </div>
            <div>
              <h2 className="text-sm font-semibold tracking-tight text-white">
                CVE & Incident State
              </h2>
              <p className="text-[11px] text-slate-400">Advisory intake & containment</p>
            </div>
          </div>
          <span className="rounded-full border border-sky-500/30 bg-sky-500/15 px-2.5 py-0.5 font-mono text-[11px] font-medium text-sky-300">
            {incident.status}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-3 text-xs">
          <div className="rounded-xl border border-white/[0.06] bg-[#080e1a]/80 p-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Advisory
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-white">
              {digest?.advisoryId ?? incident.advisoryId ?? '—'}
            </div>
            {digest && digest.aliases.length > 0 && (
              <div className="mt-1 font-mono text-[11px] text-slate-400">
                {digest.aliases.join(' · ')}
              </div>
            )}
          </div>

          <div className="rounded-xl border border-white/[0.06] bg-[#080e1a]/80 p-3">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Package & Risk
            </div>
            <div className="mt-1 font-mono text-sm font-semibold text-white">
              {digest ? `${digest.ecosystem}/${digest.package}` : incident.targetId}
            </div>
            <div className="mt-1 flex items-center gap-2 text-[11px]">
              <span className="font-semibold text-rose-300">
                {digest?.severity ?? incident.severity ?? '—'}
              </span>
              {digest?.cvss !== undefined && (
                <span className="rounded bg-white/5 px-1.5 py-0.5 font-mono tabular-nums text-slate-300">
                  CVSS {digest.cvss}
                </span>
              )}
            </div>
          </div>
        </div>

        {digest && (
          <div className="rounded-xl border border-white/[0.06] bg-[#080e1a]/80 p-3 text-xs">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Summary
            </div>
            <p className="mt-1.5 leading-relaxed text-slate-300">{digest.summary}</p>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between rounded-xl border border-dashed border-white/10 bg-white/[0.02] px-3.5 py-2.5 text-xs">
        <span className="flex items-center gap-2 font-medium text-slate-300">
          <ShieldOff className="h-3.5 w-3.5 text-slate-400" />
          Containment
        </span>
        {containment.mode === 'none' ? (
          <span className="text-[11px] text-slate-400">Chưa có containment (P2)</span>
        ) : (
          <span className="rounded-full bg-amber-500/15 px-2.5 py-0.5 font-mono text-[11px] text-amber-300">
            {containment.mode}
            {containment.expiresAt ? ` · exp ${new Date(containment.expiresAt).toLocaleTimeString()}` : ''}
          </span>
        )}
      </div>
    </section>
  );
}
