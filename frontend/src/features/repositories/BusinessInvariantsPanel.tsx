import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Scale, Trash2, Wand2 } from 'lucide-react';
import { campaignsApi, type BusinessInvariantDto } from '@/shared/api/campaignsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';
import { useWorkforceStore } from '@/store/useWorkforceStore';

/** Maps the §7.2 lifecycle onto StatusPill's shared status vocabulary (and its colours). */
function stageOf(inv: BusinessInvariantDto): string {
  if (inv.operationalizing) return 'running';
  if (!inv.frozenCheck) return 'draft';
  if (!inv.reviewedBy) return 'awaiting_approval';
  return 'approved';
}

/**
 * Design §7.2: an engineer (or the manifest) states a business rule in plain language; the
 * invariant-operationalizer composes a check, the Arbiter freezes it only if it reads false on the
 * clean app and true on a violation, and the engineer approves its plain-language summary. Only
 * reviewed invariants reach a red-team campaign.
 */
export function BusinessInvariantsPanel({ targetId }: { targetId: string }) {
  const isOrgAdmin = useWorkforceStore((s) => (s.authSession?.principal.roles ?? []).includes('org_admin'));
  const [invariants, setInvariants] = useState<BusinessInvariantDto[]>([]);
  const [statement, setStatement] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await campaignsApi.listInvariants(targetId);
      setInvariants(res.invariants);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load invariants');
    }
  }, [targetId]);

  useEffect(() => {
    let cancelled = false;
    campaignsApi
      .listInvariants(targetId)
      .then((res) => {
        if (!cancelled) setInvariants(res.invariants);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Could not load invariants');
      });
    return () => {
      cancelled = true;
    };
  }, [targetId]);

  // Operationalization runs in the background on the backend; poll while any is in flight.
  const anyRunning = invariants.some((inv) => inv.operationalizing);
  useEffect(() => {
    if (!anyRunning) return;
    const timer = window.setInterval(() => void load(), 4000);
    return () => window.clearInterval(timer);
  }, [anyRunning, load]);

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="af-subcard mt-4 space-y-3 p-4" data-testid="business-invariants-panel">
      <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
        <Scale className="h-3.5 w-3.5 text-zinc-400" />
        <span>Business invariants</span>
      </div>
      <p className="text-[0.75rem] text-zinc-500">
        Rules that must always hold (e.g. “a wallet balance never goes negative”). An agent turns each into a sandbox check;
        the Arbiter freezes it only if it really tells a violation apart from normal use, and you approve it before campaigns use it.
      </p>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <ul className="space-y-2">
        {invariants.map((inv) => {
          const stage = stageOf(inv);
          return (
            <li key={inv.id} className="rounded-2xl border border-[#26262f] bg-[#14141a] p-3">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs text-zinc-100">{inv.statement}</p>
                <StatusPill status={stage} />
              </div>
              <p className="mt-1 text-[0.6875rem] text-zinc-600">
                {inv.declaredBy === 'manifest' ? 'from antflow.target.json' : 'declared in AntFlow'}
                {inv.reviewedAt && ` · reviewed ${new Date(inv.reviewedAt).toLocaleString()}`}
              </p>
              {inv.frozenCheckSummary && (
                <p className="mt-2 rounded-xl border border-dashed border-[#2b2b34] p-2 font-mono text-[0.6875rem] leading-relaxed text-zinc-300">
                  {inv.frozenCheckSummary}
                </p>
              )}
              {inv.lastOperationalizeError && !inv.operationalizing && (
                <p className="mt-2 text-[0.6875rem] text-amber-300/80">{inv.lastOperationalizeError}</p>
              )}
              {isOrgAdmin && (
                <div className="mt-2 flex flex-wrap justify-end gap-1.5">
                  <Button
                    type="button"
                    size="xs"
                    variant="secondary"
                    disabled={busy || inv.operationalizing}
                    onClick={() => void act(() => campaignsApi.operationalizeInvariant(inv.id))}
                  >
                    <Wand2 className="h-3 w-3" />
                    {inv.frozenCheck ? 'Recompose check' : 'Compose check'}
                  </Button>
                  {inv.frozenCheck && !inv.reviewedBy && (
                    <Button
                      type="button"
                      size="xs"
                      variant="primary"
                      disabled={busy || inv.operationalizing}
                      onClick={() => void act(() => campaignsApi.reviewInvariant(inv.id))}
                    >
                      <CheckCircle2 className="h-3 w-3" /> Approve check
                    </Button>
                  )}
                  {inv.declaredBy !== 'manifest' && (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      disabled={busy || inv.operationalizing}
                      onClick={() => void act(() => campaignsApi.deleteInvariant(inv.id))}
                      aria-label="Delete invariant"
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  )}
                </div>
              )}
            </li>
          );
        })}
        {invariants.length === 0 && <li className="text-[0.75rem] text-zinc-600">No invariants declared yet.</li>}
      </ul>

      {isOrgAdmin && (
        <div className="flex gap-2">
          <input
            className="af-capsule-input w-full"
            placeholder="A merchant can only read its own statements"
            maxLength={1000}
            value={statement}
            onChange={(e) => setStatement(e.target.value)}
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy || statement.trim().length === 0}
            onClick={() =>
              void act(async () => {
                await campaignsApi.declareInvariant(targetId, statement.trim());
                setStatement('');
              })
            }
          >
            Add
          </Button>
        </div>
      )}
    </section>
  );
}
