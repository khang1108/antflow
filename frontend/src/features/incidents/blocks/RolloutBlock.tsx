import { useState } from 'react';
import { FlaskConical, OctagonX, Undo2 } from 'lucide-react';
import type { Rollout, VariantMetrics } from '@contracts/index';
import { shieldApi } from '@/shared/api/shieldApi';
import { Button } from '@/shared/ui/Button';
import { SegmentedMeter } from '@/shared/ui/SegmentedMeter';
import { StatusPill } from '@/shared/ui/StatusPill';
import { cn } from '@/shared/lib/cn';
import { useWorkforceStore } from '@/store/useWorkforceStore';

interface RolloutBlockProps {
  rollouts: Rollout[];
  onChanged: () => void;
}

const ACTIVE = new Set(['pending', 'starting', 'canary']);

function metricCell(m: VariantMetrics | null) {
  if (!m) return <span className="text-zinc-400">—</span>;
  return (
    <span className="tabular-nums">
      {m.requests} req · {m.err5xxPct.toFixed(1)}% 5xx · p95 {Math.round(m.p95Ms)}ms · {m.businessSuccessPct.toFixed(1)}% ok
    </span>
  );
}

/**
 * Pre-merge staging canary: the verified fix runs as `candidate` next to `stable` on the staging
 * replica; each step compares the two. Nothing here reaches production — the result is Draft PR
 * evidence and a human merge is still the only way the fix ships.
 */
export function RolloutBlock({ rollouts, onChanged }: RolloutBlockProps) {
  const isOrgAdmin = useWorkforceStore((s) =>
    (s.authSession?.principal.roles ?? []).includes('org_admin'),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const latest = rollouts[0];

  if (!latest) {
    return (
      <section className="af-island p-5" data-testid="rollout-block">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
          <FlaskConical className="h-3.5 w-3.5 text-sky-400" /> Staging canary
        </h2>
        <p className="mt-2 text-xs text-zinc-400">
          No staging canary for this incident. It runs only for a Trust-Gate-verified, stateless fix (level 2) under a signed Autonomy Policy.
        </p>
      </section>
    );
  }

  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusy(false);
    }
  };
  const active = ACTIVE.has(latest.status);
  const latestStepWeight = latest.steps.length > 0 ? latest.steps[latest.steps.length - 1]!.weightPct : 0;

  return (
    <section className="af-island p-5" data-testid="rollout-block">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold text-zinc-100">
          <FlaskConical className="h-3.5 w-3.5 text-sky-400" />
          Staging canary · {latest.canary.steps.join(' → ')}%
        </h2>
        <div className="flex items-center gap-2">
          <StatusPill status={latest.status} />
          {active && (
            <>
              <Button
                variant="ghost"
                disabled={!isOrgAdmin || busy}
                title={isOrgAdmin ? undefined : 'org_admin required'}
                onClick={() => void act(() => shieldApi.abortRollout(latest.id, 'Stopped from Incident Command'))}
              >
                <OctagonX className="h-3.5 w-3.5" /> Stop
              </Button>
              <Button
                variant="danger"
                disabled={!isOrgAdmin || busy}
                title={isOrgAdmin ? undefined : 'org_admin required'}
                onClick={() => void act(() => shieldApi.rollbackRollout(latest.id, 'Rolled back from Incident Command'))}
              >
                <Undo2 className="h-3.5 w-3.5" /> Roll back now
              </Button>
            </>
          )}
        </div>
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <span className="font-mono text-[0.75rem] text-zinc-400">
          commit {latest.commitSha.slice(0, 12)} · diff {latest.diffSha256.slice(0, 12)} · hold {latest.canary.holdSeconds}s / ≥{latest.canary.minRequestsPerStep} req per step
        </span>
        <div className="w-44">
          <SegmentedMeter
            value={latest.status === 'passed' ? 100 : latestStepWeight}
            segments={16}
            tone={latest.status === 'rolled_back' || latest.status === 'aborted' ? 'rose' : latest.status === 'passed' ? 'emerald' : 'sky'}
            compact
            label="Canary weight"
            valueLabel={`${latest.status === 'passed' ? 100 : latestStepWeight}%`}
          />
        </div>
      </div>

      <div className="af-subcard overflow-x-auto p-3">
        <table className="w-full text-left text-[0.75rem]">
          <thead className="text-zinc-400">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Step</th>
              <th className="py-1.5 pr-3 font-medium">Stable</th>
              <th className="py-1.5 pr-3 font-medium">Candidate</th>
              <th className="py-1.5 pr-3 font-medium">Invariants</th>
              <th className="py-1.5 pr-3 font-medium">Exploit replay</th>
              <th className="py-1.5 font-medium">Verdict</th>
            </tr>
          </thead>
          <tbody className="font-mono text-zinc-300">
            {latest.steps.map((s) => (
              <tr key={s.index} className="border-t border-dashed border-[var(--border-subtle-strong)] align-top">
                <td className="py-2 pr-3">{s.weightPct}%</td>
                <td className="py-2 pr-3">{metricCell(s.stable)}</td>
                <td className="py-2 pr-3">{metricCell(s.candidate)}</td>
                <td className="py-2 pr-3">{s.invariantsPassed === null ? '—' : s.invariantsPassed ? 'hold' : 'violated'}</td>
                <td className="py-2 pr-3">{s.exploitReplayBlocked === null ? '—' : s.exploitReplayBlocked ? 'blocked' : 'NOT blocked'}</td>
                <td className={cn('py-2', s.verdict === 'violation' ? 'text-rose-400' : s.verdict === 'pass' ? 'text-emerald-400' : 'text-zinc-400')}>
                  {s.verdict}{s.violation ? ` · ${s.violation}` : ''}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {latest.status === 'rolled_back' || latest.status === 'aborted' ? (
        <div className="mt-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-3 text-[0.75rem] text-rose-300" data-testid="rollout-rollback">
          {latest.status === 'aborted' ? 'Stopped' : 'Rolled back'}: {latest.rollbackReason ?? '—'}
          {latest.rollbackLatencyMs !== null && ` · rollback in ${latest.rollbackLatencyMs} ms`}
          {latest.candidateRequestsBeforeRollback !== null && ` · ${latest.candidateRequestsBeforeRollback} candidate requests before rollback`}
          . No Draft PR for this fix; containment stays as it was.
        </div>
      ) : latest.status === 'passed' ? (
        <div className="mt-3 rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3 text-[0.75rem] text-emerald-300">
          Every step passed at {latest.passedAt ? new Date(latest.passedAt).toLocaleTimeString() : '—'}. The result is attached to the Draft PR; a human merge is still required.
        </div>
      ) : null}
      {error && <p className="mt-2 text-[0.75rem] text-rose-400">{error}</p>}
    </section>
  );
}
