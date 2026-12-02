import { useEffect, useState } from 'react';
import { BookOpenCheck, Check, ChevronDown, ChevronRight, FlaskConical, X } from 'lucide-react';
import { campaignsApi, type SkillRegressionDto, type SkillRegressionMetricsDto, type SkillVersionDto } from '@/shared/api/campaignsApi';
import { Button } from '@/shared/ui/Button';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { useAppStore } from '@/store/useAppStore';

const TRIGGER_LABEL: Record<SkillVersionDto['triggerKind'], string> = {
  finding_confirmed: 'after a confirmed finding',
  held_out_bypass: 'after held-out variants bypassed a patch',
  missed_bug: 'after an engineer reported a missed bug',
};

const POLL_MS = 5000;

function pct(n: number | null): string {
  return n === null ? 'n/a' : `${Math.round(n * 100)}%`;
}

function Metrics({ label, m }: { label: string; m: SkillRegressionMetricsDto }) {
  return (
    <div className="min-w-0">
      <div className="text-zinc-500">{label}</div>
      <div className="text-zinc-200">
        recall {pct(m.recall)} · precision {pct(m.precision)}
      </div>
      {m.notes.length > 0 && <div className="truncate text-zinc-500" title={m.notes.join('\n')}>{m.notes.join(' · ')}</div>}
    </div>
  );
}

function RegressionSummary({ regression }: { regression: SkillRegressionDto | null }) {
  if (!regression) return <p className="mt-2 text-[0.6875rem] text-zinc-500">Answer-key regression not run yet — approval stays locked until it passes.</p>;
  if (regression.status === 'running') return <p className="mt-2 text-[0.6875rem] text-sky-300">Answer-key regression running (baseline vs. proposal)…</p>;
  if (regression.status === 'error') return <p className="mt-2 text-[0.6875rem] text-red-300">Regression could not run: {regression.error ?? 'unknown error'}</p>;
  const report = regression.report;
  return (
    <div className="mt-2 rounded-xl border border-[#26262f] p-2.5 text-[0.6875rem]">
      <div className={regression.status === 'passed' ? 'text-emerald-300' : 'text-red-300'}>
        Regression {regression.status}: {report?.reason ?? ''}
      </div>
      {report?.targets.map((t) => (
        <div key={t.targetId} className="mt-1.5 grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] gap-3">
          <div className="font-mono text-zinc-300">{t.targetId}</div>
          <Metrics label="current" m={t.baseline} />
          <Metrics label="proposed" m={t.candidate} />
        </div>
      ))}
      {report && (
        <div className="mt-1.5 text-zinc-500">
          {report.inputTokens + report.outputTokens} tokens · {report.estimatedUsd === null ? 'unpriced model' : `$${report.estimatedUsd.toFixed(4)}`}
        </div>
      )}
    </div>
  );
}

/**
 * Design §10.2: skill-improver (red) and patch-strategy-improver (blue) only propose a new skill
 * pack version. It must pass an answer-key regression (recall and precision may not drop), then an
 * org admin approves it; nothing reaches an agent before that.
 */
export function SkillVersionProposals() {
  const isOrgAdmin = useAppStore((s) => (s.authSession?.principal.roles ?? []).includes('org_admin'));
  const [proposals, setProposals] = useState<SkillVersionDto[]>([]);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const anyRunning = proposals.some((p) => p.regression?.status === 'running');

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      campaignsApi
        .listSkillVersions('proposed')
        .then((res) => {
          if (!cancelled) setProposals(res.skillVersions);
        })
        .catch(() => undefined);
    void load();
    const timer = anyRunning ? window.setInterval(() => void load(), POLL_MS) : undefined;
    return () => {
      cancelled = true;
      if (timer !== undefined) window.clearInterval(timer);
    };
  }, [anyRunning]);

  if (proposals.length === 0) return null;

  async function act(id: string, action: 'approve' | 'reject' | 'regression') {
    setBusyId(id);
    setError(null);
    try {
      if (action === 'regression') {
        const updated = await campaignsApi.startSkillRegression(id);
        setProposals((prev) => prev.map((p) => (p.id === id ? updated : p)));
      } else {
        await (action === 'approve' ? campaignsApi.approveSkillVersion(id) : campaignsApi.rejectSkillVersion(id));
        setProposals((prev) => prev.filter((p) => p.id !== id));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section className="af-island p-5" data-testid="skill-version-proposals">
      <div className="mb-3 flex items-center gap-2 border-b border-dashed border-[#26262f] pb-3 text-xs font-semibold text-zinc-100">
        <BookOpenCheck className="h-3.5 w-3.5 text-violet-300" />
        Skill updates proposed by the team ({proposals.length})
      </div>
      {error && <InlineAlert tone="danger" className="mb-3">{error}</InlineAlert>}
      <div className="space-y-2.5">
        {proposals.map((p) => {
          const running = p.regression?.status === 'running';
          return (
            <article key={p.id} className="rounded-2xl border border-[#26262f] bg-[#14141a] p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs text-zinc-100">
                    <span className="font-mono">{p.skillId}</span> v{p.version}{' '}
                    <span className="text-zinc-500">
                      · {p.team} · {p.proposedByAgent} {TRIGGER_LABEL[p.triggerKind]} on {p.targetId}
                    </span>
                  </div>
                  <p className="mt-1 whitespace-pre-line text-[0.75rem] text-zinc-400">{p.rationale}</p>
                </div>
                {isOrgAdmin && (
                  <div className="flex shrink-0 gap-2">
                    <Button variant="secondary" size="xs" disabled={busyId === p.id || running} onClick={() => void act(p.id, 'regression')}>
                      <FlaskConical className="h-3 w-3" /> {p.regression ? 'Re-run regression' : 'Run regression'}
                    </Button>
                    <Button variant="danger" size="xs" disabled={busyId === p.id} onClick={() => void act(p.id, 'reject')}>
                      <X className="h-3 w-3" /> Reject
                    </Button>
                    <Button
                      variant="primary"
                      size="xs"
                      disabled={busyId === p.id || p.regression?.status !== 'passed'}
                      title={p.regression?.status === 'passed' ? undefined : 'Approval needs a passed answer-key regression'}
                      onClick={() => void act(p.id, 'approve')}
                    >
                      <Check className="h-3 w-3" /> Approve
                    </Button>
                  </div>
                )}
              </div>
              <RegressionSummary regression={p.regression} />
              <button
                type="button"
                className="mt-2 flex items-center gap-1 text-[0.6875rem] text-zinc-500 hover:text-zinc-300"
                onClick={() => setExpanded((prev) => (prev === p.id ? null : p.id))}
              >
                {expanded === p.id ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                Proposed skill text
              </button>
              {expanded === p.id && (
                <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-xl border border-[#26262f] p-3 font-mono text-[0.6875rem] text-zinc-300">
                  {p.body}
                </pre>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}
