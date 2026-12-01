import { ShieldLifecycleControls } from './ShieldLifecycleControls';
import { useEffect, useState } from 'react';
import { ShieldAlert, ShieldCheck } from 'lucide-react';
import type { ContainmentAction, ContainmentReview, DetectionRule } from '@contracts/index';
import { shieldApi } from '@/shared/api/shieldApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { StatusPill } from '@/shared/ui/StatusPill';

interface ContainmentBlockProps {
  actions: ContainmentAction[];
  detectionRules: DetectionRule[];
  onChanged: () => void;
  merged: boolean;
}

function fmt(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString() : '—';
}

/** Advisory only: the Containment Officer's replay over recent legitimate traffic. */
function ContainmentReviewNote({ review }: { review: ContainmentReview }) {
  const pct = (review.falsePositiveRate * 100).toFixed(1);
  const tone = review.falsePositiveRate === 0 ? 'text-emerald-400' : review.falsePositiveRate < 0.01 ? 'text-amber-300' : 'text-rose-400';
  return (
    <div className="af-subcard space-y-1 px-3.5 py-2.5 text-[0.75rem]" data-testid="containment-review">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-zinc-400">
        <span className="font-medium text-zinc-200">Containment Officer review</span>
        <span>
          Est. false positives <span className={`font-mono tabular-nums ${tone}`}>{pct}%</span>
          {' '}({review.matchedLegitRequests}/{review.sampledLegitRequests} legit requests)
        </span>
      </div>
      {review.sampledLegitRequests === 0 && <p className="text-zinc-400">No recent legitimate traffic to replay yet.</p>}
      <p className="break-words text-zinc-300">{review.rationale ?? 'Rationale unavailable (model not reachable); the replay numbers above still apply.'}</p>
    </div>
  );
}

/**
 * Level 1: a deterministic block rule proposed from the confirmed exploit. It reaches the Shield
 * Gateway only after a human approves. Removal always requires an org_admin decision.
 */
export function ContainmentBlock({ actions, detectionRules, onChanged, merged }: ContainmentBlockProps) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    setError(null);
    try {
      await fn();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="af-island p-5" data-testid="containment-block">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
          <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
          Containment (Shield Gateway)
        </h2>
        <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-3 py-0.5 text-[0.72rem] text-zinc-400">
          Human-approved · expires automatically
        </span>
      </div>

      {actions.length === 0 ? (
        <p className="text-xs text-zinc-400">No containment proposed for this incident.</p>
      ) : (
        <ul className="space-y-3">
          {actions.map((a) => (
            <li key={a.id} className="af-subcard space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="break-words text-xs font-medium text-zinc-100">{a.rule.description}</div>
                  <div className="mt-0.5 break-all font-mono text-[0.75rem] text-zinc-400">
                    {a.rule.method ?? 'ANY'} {a.rule.path} · {a.rule.matchers.map((m) => `${m.location}~/${m.pattern}/`).join(' | ')}
                  </div>
                </div>
                <StatusPill status={a.status === 'active'
                  ? Date.parse(a.expiresAt) <= now ? 'expired_unprotected'
                    : Date.parse(a.expiresAt) - now <= 2 * 60 * 60_000 ? 'expiring_soon' : 'blocking'
                  : a.status} />
              </div>
              <dl className="grid grid-cols-1 gap-3 text-[0.75rem] sm:grid-cols-3">
                <div><dt className="text-zinc-400">Activated</dt><dd className="font-mono text-zinc-300">{fmt(a.activatedAt)}</dd></div>
                <div><dt className="text-zinc-400">Expires</dt><dd className="font-mono text-zinc-300">{fmt(a.expiresAt)}</dd></div>
                <div><dt className="text-zinc-400">Lifted</dt><dd className="break-words font-mono text-zinc-300">{a.liftedAt ? `${fmt(a.liftedAt)} (${a.liftReason ?? ''})` : '—'}</dd></div>
              </dl>
              {a.review && <ContainmentReviewNote review={a.review} />}
              {a.status === 'pending_approval' && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="primary" disabled={busy !== null} onClick={() => void act(a.id, () => shieldApi.decideContainment(a.id, 'approved'))}>
                    <ShieldCheck className="h-3.5 w-3.5" /> Approve block
                  </Button>
                  <Button variant="ghost" disabled={busy !== null} onClick={() => void act(a.id, () => shieldApi.decideContainment(a.id, 'rejected'))}>
                    Reject
                  </Button>
                </div>
              )}
              {a.status === 'pending_approval' && <InlineAlert tone="warning">Not protected — this rule has not been approved.</InlineAlert>}
              {(a.status === 'expired' || (a.status === 'active' && Date.parse(a.expiresAt) <= now)) && <InlineAlert tone="danger" role="status">This rule no longer protects traffic. Expiry does not resolve the incident.</InlineAlert>}
              {a.status === 'active' && Date.parse(a.expiresAt) > now && Date.parse(a.expiresAt) - now <= 2 * 60 * 60_000 && <InlineAlert tone="warning">Protection expires within 2 hours. Renew it or confirm deployment before removal.</InlineAlert>}
              <ShieldLifecycleControls action={a} merged={merged} now={now} onChanged={onChanged} />
            </li>
          ))}
        </ul>
      )}

      {detectionRules.length > 0 && (
        <div className="mt-3 border-t border-dashed border-[var(--border-subtle-strong)] pt-3 text-[0.75rem] text-zinc-400">
          Detection rules:{' '}
          {detectionRules.map((d) => (
            <span key={d.id} className="mr-3 font-mono">{d.rule.id} · {d.hits} hits</span>
          ))}
        </div>
      )}
      {error && <InlineAlert tone="danger" className="mt-3">{error}</InlineAlert>}
    </section>
  );
}
