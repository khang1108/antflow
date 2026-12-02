import type { IncidentDetail } from '@contracts/index';
import { StatusPill } from '@/shared/ui/StatusPill';

interface CveBlockProps {
  detail: IncidentDetail;
}

export function CveBlock({ detail }: CveBlockProps) {
  const { incident, cveBlock, impactBlock } = detail;
  const { digest, containment } = cveBlock;
  const hypothesis = !digest ? impactBlock.hypothesis : null;

  return (
    <section className="af-island flex h-full flex-col justify-between gap-4 p-5">
      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
          <h2 className="text-xs font-semibold text-zinc-100">
            {hypothesis ? 'Signal & Hypothesis' : 'Advisory & State'}
          </h2>
          <StatusPill status={incident.status} subtle />
        </div>

        {hypothesis ? (
          <>
            <dl className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <dt className="text-[0.75rem] text-zinc-400">CWE / Origin</dt>
                <dd className="mt-1 font-mono font-medium text-zinc-100">
                  {hypothesis.cweId} · {hypothesis.origin}
                </dd>
                {hypothesis.tt77ControlRef && (
                  <dd className="mt-0.5 font-mono text-[0.75rem] text-zinc-400">
                    {hypothesis.tt77ControlRef}
                  </dd>
                )}
              </div>

              <div>
                <dt className="text-[0.75rem] text-zinc-400">Target & Severity</dt>
                <dd className="mt-1 font-mono font-medium text-zinc-100">{incident.targetId}</dd>
                <dd className="mt-0.5 text-[0.75rem] font-medium text-rose-400">
                  {hypothesis.severity}
                </dd>
              </div>
            </dl>

            <div className="border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
              <div className="text-[0.75rem] text-zinc-400">Attack Vector</div>
              <p className="mt-1 text-xs leading-relaxed text-zinc-300">{hypothesis.attackVector}</p>
            </div>
          </>
        ) : (
          <>
            <dl className="grid grid-cols-2 gap-4 text-xs">
              <div>
                <dt className="text-[0.75rem] text-zinc-400">Advisory</dt>
                <dd className="mt-1 font-mono font-medium text-zinc-100">
                  {digest?.advisoryId ?? incident.advisoryId ?? '—'}
                </dd>
                {digest && digest.aliases.length > 0 && (
                  <dd className="mt-0.5 font-mono text-[0.75rem] text-zinc-400">
                    {digest.aliases.join(', ')}
                  </dd>
                )}
              </div>

              <div>
                <dt className="text-[0.75rem] text-zinc-400">Package & Risk</dt>
                <dd className="mt-1 font-mono font-medium text-zinc-100">
                  {digest ? `${digest.ecosystem}/${digest.package}` : incident.targetId}
                </dd>
                <dd className="mt-0.5 flex items-center gap-2 text-[0.75rem]">
                  <span className="font-medium text-rose-400">
                    {digest?.severity ?? incident.severity ?? '—'}
                  </span>
                  {digest?.cvss !== undefined && (
                    <span className="font-mono text-zinc-400 tabular-nums">
                      CVSS {digest.cvss}
                    </span>
                  )}
                </dd>
              </div>
            </dl>

            {digest && (
              <div className="border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
                <div className="text-[0.75rem] text-zinc-400">Summary</div>
                <p className="mt-1 text-xs leading-relaxed text-zinc-300">{digest.summary}</p>
              </div>
            )}
          </>
        )}
      </div>

      <div className="flex items-center justify-between border-t border-dashed border-[var(--border-subtle-strong)] pt-3 text-xs">
        <span className="text-zinc-400">Containment</span>
        {containment.mode === 'none' ? (
          <span className="text-[0.75rem] text-zinc-400">None</span>
        ) : (
          <span className="font-mono text-[0.75rem] text-amber-400">
            {containment.mode}
            {containment.expiresAt ? ` · exp ${new Date(containment.expiresAt).toLocaleTimeString()}` : ''}
          </span>
        )}
      </div>
    </section>
  );
}
