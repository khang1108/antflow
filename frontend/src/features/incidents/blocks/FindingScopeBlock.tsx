import { Network } from 'lucide-react';
import type { IncidentDetail } from '@contracts/index';

/**
 * Design §14.8: for every finding, the system it was found in, the member the exploit entered (and
 * whether that entry is public-facing or internal), and the repository root-cause-analyst chose to
 * fix. The arbiter-judge session behind the patch verdict is linked from the verification report.
 */
export function FindingScopeBlock({ detail }: { detail: IncidentDetail }) {
  const findings = detail.remediationBlock.findings.filter((f) => f.systemId || f.entryServiceId || f.fixTargetId);
  if (findings.length === 0) return null;
  return (
    <section className="af-subcard space-y-2 p-4" data-testid="finding-scope-block">
      <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
        <Network className="h-3.5 w-3.5 text-zinc-400" /> Where it was found and fixed
      </div>
      <ul className="space-y-1.5 text-[0.75rem] text-zinc-400">
        {findings.map((f) => (
          <li key={f.id} className="rounded-xl border border-[#26262f] px-3 py-2">
            <p className="text-zinc-200">{f.title}</p>
            <p className="mt-0.5 text-[0.6875rem]">
              {f.systemId && (
                <>
                  system <span className="font-mono">{f.systemId}</span> ·{' '}
                </>
              )}
              entered via <span className="font-mono text-zinc-300">{f.entryServiceId ?? detail.incident.targetId}</span>
              {f.entryExposure && ` (${f.entryExposure === 'public' ? 'public-facing' : 'internal: assume-breach'})`} · fix in{' '}
              <span className="font-mono text-zinc-300">{f.fixTargetId ?? 'not chosen yet'}</span>
              {f.trustReport?.judgeSessionId && (
                <>
                  {' '}
                  · patch judge session <span className="font-mono">{f.trustReport.judgeSessionId}</span>
                </>
              )}
            </p>
          </li>
        ))}
      </ul>
    </section>
  );
}
