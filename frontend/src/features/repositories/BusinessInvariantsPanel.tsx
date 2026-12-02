import { useCallback, useEffect, useState } from 'react';
import { Scale, Trash2 } from 'lucide-react';
import { campaignsApi, type BusinessInvariantDto } from '@/shared/api/campaignsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { useWorkforceStore } from '@/store/useWorkforceStore';

/**
 * Design §7.2 (v2): an engineer (or the manifest) states a business rule in plain language. There is
 * no compose/freeze/review step any more: the arbiter-judge reads every invariant of the system and
 * cites the recorded requests that show a violation. Declare and delete only.
 */
export function BusinessInvariantsPanel({ targetId }: { targetId: string }) {
  const isEngineer = useWorkforceStore((s) => (s.authSession?.principal.roles ?? []).some((r) => r === 'org_admin' || r === 'security_engineer'));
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
        Rules that must always hold (e.g. “a wallet balance never goes negative”). Every campaign on this repository's system
        hands them to the arbiter-judge, which confirms a violation only by citing the recorded requests that show it.
      </p>

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      <ul className="space-y-2">
        {invariants.map((inv) => (
          <li key={inv.id} className="rounded-2xl border border-[#26262f] bg-[#14141a] p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="text-xs text-zinc-100">{inv.statement}</p>
              {isEngineer && inv.declaredBy !== 'manifest' && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => void act(() => campaignsApi.deleteInvariant(inv.id))}
                  aria-label="Delete invariant"
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              )}
            </div>
            <p className="mt-1 text-[0.6875rem] text-zinc-600">
              {inv.declaredBy === 'manifest' ? 'from antflow.target.json (edit the manifest to remove it)' : 'declared in AntFlow'}
            </p>
          </li>
        ))}
        {invariants.length === 0 && <li className="text-[0.75rem] text-zinc-600">No invariants declared yet.</li>}
      </ul>

      {isEngineer && (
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
