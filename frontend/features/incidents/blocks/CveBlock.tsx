import { ShieldAlert, ShieldOff } from 'lucide-react';
import type { IncidentDetail } from '@contracts/index';

interface CveBlockProps {
  detail: IncidentDetail;
}

export function CveBlock({ detail }: CveBlockProps) {
  const { incident, cveBlock } = detail;
  const { digest, containment } = cveBlock;

  return (
    <section className="flex flex-col gap-3 rounded-xl border border-white/10 bg-[#0d1526] p-4">
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
          <ShieldAlert className="h-4 w-4 text-sky-400" />
          1. CVE & Incident State
        </h2>
        <span className="rounded-full border border-sky-500/30 bg-sky-500/15 px-2.5 py-0.5 text-[11px] font-medium text-sky-300">
          {incident.status}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 text-xs">
        <div className="rounded-lg border border-white/5 bg-[#080e1a] p-2.5">
          <div className="text-[11px] text-slate-400">Advisory</div>
          <div className="mt-0.5 font-mono font-medium text-white">
            {digest?.advisoryId ?? incident.advisoryId ?? '—'}
          </div>
          {digest && digest.aliases.length > 0 && (
            <div className="mt-0.5 text-[11px] text-slate-400">{digest.aliases.join(', ')}</div>
          )}
        </div>

        <div className="rounded-lg border border-white/5 bg-[#080e1a] p-2.5">
          <div className="text-[11px] text-slate-400">Package & Severity</div>
          <div className="mt-0.5 font-mono text-white">
            {digest ? `${digest.ecosystem}/${digest.package}` : incident.targetId}
          </div>
          <div className="mt-0.5 text-[11px] text-slate-400">
            {digest?.severity ?? incident.severity ?? '—'}
            {digest?.cvss !== undefined ? ` · CVSS ${digest.cvss}` : ''}
          </div>
        </div>
      </div>

      {digest && (
        <div className="rounded-lg border border-white/5 bg-[#080e1a] p-2.5 text-xs text-slate-300">
          <div className="text-[11px] text-slate-400">Summary</div>
          <p className="mt-1 leading-relaxed">{digest.summary}</p>
        </div>
      )}

      <div className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.02] px-3 py-2 text-xs">
        <span className="flex items-center gap-1.5 text-slate-300">
          <ShieldOff className="h-3.5 w-3.5 text-slate-400" />
          Containment
        </span>
        {containment.mode === 'none' ? (
          <span className="text-[11px] text-slate-400">Chưa có containment (P2)</span>
        ) : (
          <span className="font-mono text-[11px] text-amber-300">
            {containment.mode}
            {containment.expiresAt ? ` · exp ${new Date(containment.expiresAt).toLocaleTimeString()}` : ''}
          </span>
        )}
      </div>
    </section>
  );
}
