import { useState } from 'react';
import { ShieldAlert, ShieldCheck, ShieldOff } from 'lucide-react';
import type { ContainmentAction, DetectionRule } from '@contracts/index';
import { shieldApi } from '@/shared/api/shieldApi';
import { Button } from '@/shared/ui/Button';
import { cn } from '@/shared/lib/cn';

interface ContainmentBlockProps {
  actions: ContainmentAction[];
  detectionRules: DetectionRule[];
  onChanged: () => void;
}

const STATUS_STYLE: Record<ContainmentAction['status'], string> = {
  pending_approval: 'border-amber-500/40 text-amber-300',
  active: 'border-emerald-500/40 text-emerald-300',
  lifted: 'border-zinc-700 text-zinc-400',
  expired: 'border-zinc-700 text-zinc-500',
};

const STATUS_LABEL: Record<ContainmentAction['status'], string> = {
  pending_approval: 'Awaiting approval',
  active: 'Blocking',
  lifted: 'Lifted',
  expired: 'Expired',
};

function fmt(iso: string | null): string {
  return iso ? new Date(iso).toLocaleString() : '—';
}

/**
 * Level 1: a deterministic block rule proposed from the confirmed exploit. It reaches the Shield
 * Gateway only after a human approves; lifting before the incident is resolved needs org_admin.
 */
export function ContainmentBlock({ actions, detectionRules, onChanged }: ContainmentBlockProps) {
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
    <section className="rounded-lg border border-zinc-800 bg-[#111114] p-4" data-testid="containment-block">
      <div className="mb-3 flex items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
          <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
          Containment (Shield Gateway)
        </h2>
        <span className="text-[0.75rem] text-zinc-500">Human-approved · expires automatically</span>
      </div>

      {actions.length === 0 ? (
        <p className="text-xs text-zinc-500">No containment proposed for this incident.</p>
      ) : (
        <ul className="space-y-3">
          {actions.map((a) => (
            <li key={a.id} className="space-y-2 rounded-md border border-zinc-800/80 bg-[#0c0c0f] p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-medium text-zinc-100">{a.rule.description}</div>
                  <div className="mt-0.5 font-mono text-[0.75rem] text-zinc-500">
                    {a.rule.method ?? 'ANY'} {a.rule.path} · {a.rule.matchers.map((m) => `${m.location}~/${m.pattern}/`).join(' | ')}
                  </div>
                </div>
                <span className={cn('rounded border px-1.5 py-0.5 text-[0.6875rem] font-medium', STATUS_STYLE[a.status])}>
                  {STATUS_LABEL[a.status]}
                </span>
              </div>
              <dl className="grid grid-cols-3 gap-2 text-[0.75rem]">
                <div><dt className="text-zinc-500">Activated</dt><dd className="font-mono text-zinc-300">{fmt(a.activatedAt)}</dd></div>
                <div><dt className="text-zinc-500">Expires</dt><dd className="font-mono text-zinc-300">{fmt(a.expiresAt)}</dd></div>
                <div><dt className="text-zinc-500">Lifted</dt><dd className="font-mono text-zinc-300">{a.liftedAt ? `${fmt(a.liftedAt)} (${a.liftReason ?? ''})` : '—'}</dd></div>
              </dl>
              {a.status === 'pending_approval' && (
                <div className="flex gap-2">
                  <Button variant="primary" disabled={busy !== null} onClick={() => void act(a.id, () => shieldApi.decideContainment(a.id, 'approved'))}>
                    <ShieldCheck className="h-3.5 w-3.5" /> Approve block
                  </Button>
                  <Button variant="ghost" disabled={busy !== null} onClick={() => void act(a.id, () => shieldApi.decideContainment(a.id, 'rejected'))}>
                    Reject
                  </Button>
                </div>
              )}
              {a.status === 'active' && (
                <Button variant="danger" disabled={busy !== null} onClick={() => void act(a.id, () => shieldApi.liftContainment(a.id, 'Lifted from Incident Command'))}>
                  <ShieldOff className="h-3.5 w-3.5" /> Lift (org_admin)
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {detectionRules.length > 0 && (
        <div className="mt-3 border-t border-zinc-800/70 pt-3 text-[0.75rem] text-zinc-400">
          Detection rules:{' '}
          {detectionRules.map((d) => (
            <span key={d.id} className="mr-3 font-mono">{d.rule.id} · {d.hits} hits</span>
          ))}
        </div>
      )}
      {error && <p className="mt-2 text-[0.75rem] text-rose-400">{error}</p>}
    </section>
  );
}
