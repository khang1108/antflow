import { useEffect, useState } from 'react';
import { ShieldHalf } from 'lucide-react';
import { campaignsApi, type FallbackPrincipalDto, type RulesOfEngagementDto } from '@/shared/api/campaignsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { errorMessage, useEngineerRole } from '../campaigns/useEngineerRole';

const lines = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

const EXAMPLE_PRINCIPALS: FallbackPrincipalDto[] = [
  { name: 'merchant_a', description: 'A merchant account', headersFromEnv: { Authorization: 'MERCHANT_A_TOKEN' }, ownedObjects: [] },
];

/**
 * Design §10 row 2: per-repository rules of engagement, enforced by the backend on every campaign
 * and judge probe (a refused request is never sent). Fallback test accounts name env vars in the
 * repo's vaulted .env; no credential value is ever entered or shown here.
 */
export function RulesOfEngagementPanel({ targetId }: { targetId: string }) {
  const isEngineer = useEngineerRole();
  const [inScope, setInScope] = useState('');
  const [outOfScope, setOutOfScope] = useState('');
  const [rate, setRate] = useState(300);
  const [intensity, setIntensity] = useState<RulesOfEngagementDto['intensity']>('standard');
  const [principals, setPrincipals] = useState('[]');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    campaignsApi
      .getRulesOfEngagement(targetId)
      .then((res) => {
        if (cancelled) return;
        setInScope(res.rules.inScope.join('\n'));
        setOutOfScope(res.rules.outOfScope.join('\n'));
        setRate(res.rules.rateLimitPerMinute);
        setIntensity(res.rules.intensity);
        setPrincipals(JSON.stringify(res.rules.fallbackPrincipals, null, 2));
        setUpdatedAt(res.updatedAt);
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(errorMessage(err, 'Could not load rules of engagement'));
      });
    return () => {
      cancelled = true;
    };
  }, [targetId]);

  const save = async () => {
    setError(null);
    setSaved(false);
    let fallbackPrincipals: FallbackPrincipalDto[];
    try {
      fallbackPrincipals = JSON.parse(principals) as FallbackPrincipalDto[];
      if (!Array.isArray(fallbackPrincipals)) throw new Error('not an array');
    } catch {
      setError('Fallback test accounts must be a JSON array (see the example).');
      return;
    }
    setBusy(true);
    try {
      const res = await campaignsApi.putRulesOfEngagement(targetId, {
        inScope: lines(inScope),
        outOfScope: lines(outOfScope),
        rateLimitPerMinute: rate,
        intensity,
        fallbackPrincipals,
      });
      setUpdatedAt(res.updatedAt);
      setSaved(true);
    } catch (err) {
      setError(errorMessage(err, 'Could not save rules of engagement'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="af-subcard mt-4 space-y-3 p-4" data-testid="rules-of-engagement-panel">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-zinc-100">
          <ShieldHalf className="h-3.5 w-3.5 text-zinc-400" />
          <span>Rules of engagement</span>
        </div>
        {updatedAt && <span className="text-[0.6875rem] text-zinc-600">updated {new Date(updatedAt).toLocaleString()}</span>}
      </div>
      <p className="text-[0.75rem] text-zinc-500">
        One route per line: optional method, then a path with <code>*</code> (one segment), <code>**</code> (the rest) or <code>:param</code>, e.g.{' '}
        <code>GET /admin/**</code>. Empty in-scope = every route except the out-of-scope ones.
      </p>
      {error && <InlineAlert tone="danger">{error}</InlineAlert>}
      {saved && <InlineAlert tone="success">Saved. Applies to the next probe of every running and future campaign.</InlineAlert>}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <label className="space-y-1 text-[0.75rem] text-zinc-400">
          <span>In scope</span>
          <textarea className="af-capsule-input h-24 w-full font-mono text-[0.6875rem]" value={inScope} onChange={(e) => setInScope(e.target.value)} disabled={!isEngineer} />
        </label>
        <label className="space-y-1 text-[0.75rem] text-zinc-400">
          <span>Out of scope</span>
          <textarea className="af-capsule-input h-24 w-full font-mono text-[0.6875rem]" value={outOfScope} onChange={(e) => setOutOfScope(e.target.value)} disabled={!isEngineer} />
        </label>
        <label className="space-y-1 text-[0.75rem] text-zinc-400">
          <span>Requests per minute (whole repo)</span>
          <input
            type="number"
            min={1}
            max={3000}
            className="af-capsule-input w-full"
            value={rate}
            onChange={(e) => setRate(Number(e.target.value))}
            disabled={!isEngineer}
          />
        </label>
        <label className="space-y-1 text-[0.75rem] text-zinc-400">
          <span>Intensity (per probe: low 10 req / 2 parallel, standard 40 / 10, high 120 / 50)</span>
          <select className="af-capsule-input w-full" value={intensity} onChange={(e) => setIntensity(e.target.value as RulesOfEngagementDto['intensity'])} disabled={!isEngineer}>
            <option value="low">low</option>
            <option value="standard">standard</option>
            <option value="high">high</option>
          </select>
        </label>
      </div>

      <label className="block space-y-1 text-[0.75rem] text-zinc-400">
        <span>Fallback test accounts (used when agents cannot sign up themselves; header → env var name in the vaulted .env)</span>
        <textarea
          className="af-capsule-input h-28 w-full font-mono text-[0.6875rem]"
          value={principals}
          onChange={(e) => setPrincipals(e.target.value)}
          disabled={!isEngineer}
          placeholder={JSON.stringify(EXAMPLE_PRINCIPALS, null, 2)}
        />
      </label>

      {isEngineer && (
        <div className="flex justify-end">
          <Button size="sm" variant="primary" disabled={busy} onClick={() => void save()}>
            Save rules
          </Button>
        </div>
      )}
    </section>
  );
}
