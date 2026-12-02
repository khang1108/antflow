import { useEffect, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Download, ShieldQuestion } from 'lucide-react';
import { campaignsApi, type VexStatementDto } from '@/shared/api/campaignsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';
import { useWorkforceStore } from '@/store/useWorkforceStore';

const POLL_MS = 10_000;

/** Negative chain results a human signs off before they are exported as `not_affected`. */
const REVIEWABLE: ReadonlySet<VexStatementDto['status']> = new Set(['not_present', 'present_not_reachable', 'reachable_not_triggerable']);

const QUESTION_LABEL: Record<VexStatementDto['evidence'][number]['question'], string> = {
  installed: '1 · installed?',
  called: '2 · called?',
  triggerable: '3 · triggerable?',
  exploitable: '4 · exploitable?',
};

/**
 * Design §6: the advisory chain's result per target and advisory. Each statement carries the
 * evidence of every step that ran; an org admin reviews negative ones, and the OpenVEX export only
 * claims `not_affected` for reviewed statements.
 */
export function VexStatementsPanel({ onOpenIncident }: { onOpenIncident: (incidentId: string) => void }) {
  const isOrgAdmin = useWorkforceStore((s) => (s.authSession?.principal.roles ?? []).includes('org_admin'));
  const [statements, setStatements] = useState<VexStatementDto[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      campaignsApi
        .listVex()
        .then((res) => {
          if (!cancelled) setStatements(res.statements);
        })
        .catch(() => undefined);
    void load();
    const timer = window.setInterval(() => void load(), POLL_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  async function review(id: string) {
    setBusyId(id);
    setError(null);
    try {
      const updated = await campaignsApi.reviewVex(id);
      setStatements((prev) => prev.map((s) => (s.id === id ? updated : s)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Review failed');
    } finally {
      setBusyId(null);
    }
  }

  async function exportOpenVex() {
    setError(null);
    try {
      const doc = await campaignsApi.exportOpenVex();
      const url = URL.createObjectURL(new Blob([JSON.stringify(doc, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'antflow.openvex.json';
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed');
    }
  }

  return (
    <section className="af-island p-5" data-testid="vex-statements-panel">
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-dashed border-[#26262f] pb-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
          <ShieldQuestion className="h-3.5 w-3.5 text-sky-300" />
          VEX statements ({statements.length})
        </div>
        <Button variant="secondary" size="xs" disabled={statements.length === 0} onClick={() => void exportOpenVex()}>
          <Download className="h-3 w-3" /> OpenVEX
        </Button>
      </div>
      {error && <InlineAlert tone="danger" className="mb-3">{error}</InlineAlert>}
      {statements.length === 0 && <p className="text-[0.75rem] text-zinc-500">No advisory has been through the chain yet.</p>}
      <ul className="space-y-2">
        {statements.map((s) => {
          const last = s.evidence[s.evidence.length - 1];
          const reviewable = REVIEWABLE.has(s.status);
          return (
            <li key={s.id} className="rounded-xl border border-[#26262f] px-3 py-2 text-[0.75rem]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="font-mono text-zinc-100">{s.advisoryId}</span>
                  <span className="text-zinc-500">
                    {s.package} · {s.targetId}
                  </span>
                  <StatusPill status={s.status} subtle />
                  {reviewable && (s.reviewedAt ? <span className="text-emerald-300">reviewed</span> : <span className="text-amber-300">awaiting review</span>)}
                </div>
                <div className="flex shrink-0 gap-2">
                  {s.incidentId && (
                    <Button variant="secondary" size="xs" onClick={() => onOpenIncident(s.incidentId!)}>
                      Incident
                    </Button>
                  )}
                  {isOrgAdmin && reviewable && !s.reviewedAt && (
                    <Button variant="primary" size="xs" disabled={busyId === s.id} onClick={() => void review(s.id)}>
                      <Check className="h-3 w-3" /> Sign off
                    </Button>
                  )}
                </div>
              </div>
              {last && <p className="mt-1 text-zinc-400">{last.detail}</p>}
              <button
                type="button"
                className="mt-1 flex items-center gap-1 text-[0.6875rem] text-zinc-500 hover:text-zinc-300"
                onClick={() => setExpanded((prev) => (prev === s.id ? null : s.id))}
              >
                {expanded === s.id ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                Evidence chain
              </button>
              {expanded === s.id && (
                <ol className="mt-1.5 space-y-1 border-l border-dashed border-[#26262f] pl-3">
                  {s.evidence.map((e) => (
                    <li key={e.step}>
                      <span className="font-mono text-zinc-300">{QUESTION_LABEL[e.question]}</span> <span className="text-zinc-400">{e.detail}</span>
                      {e.fixCommits && e.fixCommits.length > 0 && (
                        <div className="text-zinc-500">fix: {e.fixCommits.map((c) => c.url).join(', ')}</div>
                      )}
                      {e.assessment && (
                        <div className="text-zinc-500">
                          condition: {e.assessment.condition} · carrier: {e.assessment.carrier}
                          {e.assessment.evidence.length > 0 ? ` · ${e.assessment.evidence.join(', ')}` : ''}
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
