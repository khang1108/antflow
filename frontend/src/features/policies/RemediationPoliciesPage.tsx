import { useEffect, useState, type FormEvent } from 'react';
import { FileCheck2, GitBranch, Lock, XCircle } from 'lucide-react';
import { canaryConfigSchema, DEFAULT_CANARY_CONFIG, type RemediationPolicy } from '@contracts/index';
import { policiesApi, type SecurityTargetSummary } from '@/shared/api/policiesApi';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { InsightCard } from '@/shared/ui/IslandCard';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusPill } from '@/shared/ui/StatusPill';

function defaultExpiresAtLocal(): string {
  const date = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

const INPUT_CLASS = 'af-capsule-input w-full';

export function RemediationPoliciesPage() {
  const showToast = useWorkforceStore((s) => s.showToast);
  const isOrgAdmin = useWorkforceStore((s) =>
    (s.authSession?.principal.roles ?? []).includes('org_admin'),
  );

  const [policies, setPolicies] = useState<RemediationPolicy[]>([]);
  const [targets, setTargets] = useState<SecurityTargetSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const [targetId, setTargetId] = useState('');
  const [githubRepo, setGithubRepo] = useState('');
  const [expiresAtLocal, setExpiresAtLocal] = useState(defaultExpiresAtLocal);
  const [level2Enabled, setLevel2Enabled] = useState(false);
  const [protectedPathsText, setProtectedPathsText] = useState('src/ledger/**');
  const [stepsText, setStepsText] = useState(DEFAULT_CANARY_CONFIG.steps.join(', '));
  const [holdSeconds, setHoldSeconds] = useState(String(DEFAULT_CANARY_CONFIG.holdSeconds));
  const [minRequests, setMinRequests] = useState(String(DEFAULT_CANARY_CONFIG.minRequestsPerStep));
  const [max5xxDelta, setMax5xxDelta] = useState(String(DEFAULT_CANARY_CONFIG.thresholds.max5xxDeltaPct));
  const [maxP95Ratio, setMaxP95Ratio] = useState(String(DEFAULT_CANARY_CONFIG.thresholds.maxP95Ratio));
  const [maxBizDrop, setMaxBizDrop] = useState(String(DEFAULT_CANARY_CONFIG.thresholds.maxBusinessSuccessDropPct));

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [loadedPolicies, loadedTargets] = await Promise.all([
          policiesApi.list(),
          policiesApi.listTargets().catch(() => [] as SecurityTargetSummary[]),
        ]);
        if (cancelled) return;
        setPolicies(loadedPolicies);
        setTargets(loadedTargets);
        const first = loadedTargets[0];
        if (first) {
          setTargetId((prev) => prev || first.targetId);
          if (first.githubRepo) {
            setGithubRepo((prev) => prev || first.githubRepo || '');
          }
        }
      } catch (err) {
        if (!cancelled) {
          showToast(err instanceof Error ? err.message : 'Failed to load remediation policies.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  function handleTargetChange(nextTargetId: string) {
    setTargetId(nextTargetId);
    const matched = targets.find((t) => t.targetId === nextTargetId);
    if (matched?.githubRepo) {
      setGithubRepo(matched.githubRepo);
    }
  }

  async function handleSign(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    const trimmedTarget = targetId.trim();
    const trimmedRepo = githubRepo.trim();
    if (!trimmedTarget || !trimmedRepo) {
      showToast('Target ID and GitHub repo (owner/repo) are required.');
      return;
    }

    const parsedDate = new Date(expiresAtLocal);
    if (Number.isNaN(parsedDate.getTime()) || parsedDate.getTime() <= Date.now()) {
      showToast('Expiration date must be in the future.');
      return;
    }

    const hold = Number(holdSeconds);
    const canary = canaryConfigSchema.safeParse({
      steps: stepsText.split(/[\s,]+/).filter(Boolean).map(Number),
      holdSeconds: hold,
      minRequestsPerStep: Number(minRequests),
      maxStepSeconds: Math.max(hold * 4, DEFAULT_CANARY_CONFIG.maxStepSeconds),
      thresholds: {
        ...DEFAULT_CANARY_CONFIG.thresholds,
        max5xxDeltaPct: Number(max5xxDelta),
        maxP95Ratio: Number(maxP95Ratio),
        maxBusinessSuccessDropPct: Number(maxBizDrop),
      },
    });
    if (level2Enabled && !canary.success) {
      showToast(`Canary settings invalid: ${canary.error.issues[0]?.message ?? 'check the values'}`);
      return;
    }

    setSubmitting(true);
    try {
      const created = await policiesApi.sign({
        targetId: trimmedTarget,
        githubRepo: trimmedRepo,
        branchPrefix: 'antflow/fix-',
        expiresAt: parsedDate.toISOString(),
        level2Enabled,
        protectedPaths: protectedPathsText.split(/[\n,]+/).map((p) => p.trim()).filter(Boolean),
        ...(canary.success ? { canary: canary.data } : {}),
      });
      setPolicies((prev) => [created, ...prev]);
      showToast(`Signed Autonomy Policy for ${created.githubRepo}${created.level2Enabled ? ' (staging canary on)' : ''}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to sign remediation policy.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevoke(policy: RemediationPolicy) {
    if (revokingId) return;
    setRevokingId(policy.id);
    try {
      const updated = await policiesApi.revoke(policy.id, 'Revoked via Policies console');
      setPolicies((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      showToast(`Revoked policy for ${policy.githubRepo}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to revoke policy.');
    } finally {
      setRevokingId(null);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Autonomy Policies"
        subtitle="Authorize Draft PR publishing and the pre-merge staging canary per repository. Merging and production deploys always stay with humans (hard_deny)."
      />

      <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[1.08fr_1.42fr]">
        {/* Left Island: Sign Policy Form */}
        <section className="af-island p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
            <h2 className="text-xs font-semibold text-zinc-100">Sign Autonomy Policy</h2>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 text-[0.72rem] text-zinc-400">
              <Lock className="h-3 w-3 text-emerald-400" />
              Allowed action: <span className="font-mono text-zinc-200">open_draft_pr</span>
            </span>
          </div>

          <form onSubmit={handleSign} className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
            <label className="space-y-1">
              <span className="block text-[0.75rem] font-medium text-zinc-400">Target ID</span>
              {targets.length > 0 ? (
                <select
                  value={targetId}
                  onChange={(e) => handleTargetChange(e.target.value)}
                  className={INPUT_CLASS}
                >
                  {targets.map((t) => (
                    <option key={t.id} value={t.targetId}>
                      {t.targetId} {t.githubRepo ? `(${t.githubRepo})` : ''}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={targetId}
                  onChange={(e) => setTargetId(e.target.value)}
                  placeholder="minibank-mobile"
                  className={INPUT_CLASS}
                />
              )}
            </label>

            <label className="space-y-1">
              <span className="block text-[0.75rem] font-medium text-zinc-400">
                GitHub Repository (owner/repo)
              </span>
              <input
                type="text"
                value={githubRepo}
                onChange={(e) => setGithubRepo(e.target.value)}
                placeholder="org/minibank-mobile"
                className={`${INPUT_CLASS} font-mono`}
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[0.75rem] font-medium text-zinc-400">Branch Prefix</span>
              <input
                type="text"
                value="antflow/fix-"
                readOnly
                className="af-capsule-input w-full cursor-not-allowed font-mono text-zinc-400 opacity-75"
              />
            </label>

            <label className="space-y-1">
              <span className="block text-[0.75rem] font-medium text-zinc-400">Expires At</span>
              <input
                type="datetime-local"
                value={expiresAtLocal}
                onChange={(e) => setExpiresAtLocal(e.target.value)}
                className={INPUT_CLASS}
              />
            </label>

            <fieldset className="af-subcard space-y-3 p-4 sm:col-span-2">
              <label className="flex items-center gap-2 text-xs text-zinc-200">
                <input type="checkbox" checked={level2Enabled} onChange={(e) => setLevel2Enabled(e.target.checked)} data-testid="policy-level2" />
                Level 2: run a staging canary for verified stateless fixes before opening the Draft PR
              </label>
              <p className="text-[0.75rem] text-zinc-400">
                The canary runs on the staging replica with synthetic traffic only. Its result is attached to the Draft PR as evidence;
                production changes only when a human merges. Containment (gateway blocks) always waits for human approval.
              </p>
              <div className="grid grid-cols-2 gap-3">
                <label className="col-span-2 space-y-1">
                  <span className="block text-[0.75rem] font-medium text-zinc-400">Protected paths (force level 3; comma or newline)</span>
                  <input type="text" value={protectedPathsText} onChange={(e) => setProtectedPathsText(e.target.value)} className={`${INPUT_CLASS} font-mono`} />
                </label>
                <details className="col-span-2 rounded-lg border border-[#24242d] bg-[var(--bg-input)] px-3 py-2">
                  <summary className="cursor-pointer text-[0.75rem] font-medium text-zinc-300 select-none">
                    Advanced canary thresholds
                  </summary>
                  <div className="mt-3 grid grid-cols-2 gap-3">
                    <label className="space-y-1">
                      <span className="block text-[0.75rem] font-medium text-zinc-400">Canary steps (%)</span>
                      <input type="text" value={stepsText} onChange={(e) => setStepsText(e.target.value)} disabled={!level2Enabled} className={`${INPUT_CLASS} font-mono`} />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[0.75rem] font-medium text-zinc-400">Hold per step (s)</span>
                      <input type="number" min={10} value={holdSeconds} onChange={(e) => setHoldSeconds(e.target.value)} disabled={!level2Enabled} className={INPUT_CLASS} />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[0.75rem] font-medium text-zinc-400">Min requests per step</span>
                      <input type="number" min={1} value={minRequests} onChange={(e) => setMinRequests(e.target.value)} disabled={!level2Enabled} className={INPUT_CLASS} />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[0.75rem] font-medium text-zinc-400">Max 5xx increase (pp)</span>
                      <input type="number" min={0} step="0.1" value={max5xxDelta} onChange={(e) => setMax5xxDelta(e.target.value)} disabled={!level2Enabled} className={INPUT_CLASS} />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[0.75rem] font-medium text-zinc-400">Max p95 ratio (×)</span>
                      <input type="number" min={1} step="0.1" value={maxP95Ratio} onChange={(e) => setMaxP95Ratio(e.target.value)} disabled={!level2Enabled} className={INPUT_CLASS} />
                    </label>
                    <label className="space-y-1">
                      <span className="block text-[0.75rem] font-medium text-zinc-400">Max business success drop (pp)</span>
                      <input type="number" min={0} step="0.1" value={maxBizDrop} onChange={(e) => setMaxBizDrop(e.target.value)} disabled={!level2Enabled} className={INPUT_CLASS} />
                    </label>
                  </div>
                </details>
              </div>
            </fieldset>

            <div className="sm:col-span-2">
              <InsightCard
                tone="neutral"
                icon={<Lock className="h-3.5 w-3.5" />}
                title="Branch Protection Guardrail"
              >
                Requires active branch protection with review enforcement on the base branch;
                otherwise verified findings fall back to human approval.
              </InsightCard>
            </div>

            <div className="flex justify-end border-t border-dashed border-[var(--border-subtle-strong)] pt-3 sm:col-span-2">
              <Button
                type="submit"
                variant="primary"
                disabled={!isOrgAdmin || submitting}
                title={isOrgAdmin ? undefined : 'org_admin required'}
              >
                {submitting ? 'Signing…' : 'Sign Policy'}
              </Button>
            </div>
          </form>
        </section>

        {/* Right Island: Signed Policies List */}
        <section className="af-island p-5">
          <div className="mb-3 flex items-center justify-between border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
            <h2 className="text-xs font-semibold text-zinc-100">
              Signed Policies ({policies.length})
            </h2>
            <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.7rem] text-zinc-400 tabular-nums">
              {policies.filter((p) => p.status === 'active').length} active
            </span>
          </div>

          {loading ? (
            <div className="py-10 text-center text-xs text-zinc-400">
              Loading autonomy policies…
            </div>
          ) : policies.length === 0 ? (
            <EmptyState
              icon={<FileCheck2 className="h-5 w-5" />}
              title="No autonomy policies signed"
              description="Sign a policy on the left to allow verified fixes to open Draft PRs automatically when branch protection is enabled."
            />
          ) : (
            <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)]">
              {policies.map((policy) => (
                <article
                  key={policy.id}
                  className="af-row-capsule flex flex-wrap items-center justify-between gap-4 px-3 py-3.5"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-xs font-semibold text-zinc-100">
                        {policy.githubRepo}
                      </span>
                      <StatusPill status={policy.status} />
                      <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 font-mono text-[0.7rem] text-zinc-400">
                        {policy.targetId}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.75rem] text-zinc-400">
                      <span className="inline-flex items-center gap-1 font-mono text-zinc-400">
                        <GitBranch className="h-3 w-3 text-zinc-400" />
                        {policy.branchPrefix}*
                      </span>
                      <span>Signed by {policy.signedBy}</span>
                      <span className="tabular-nums">Expires {formatDate(policy.expiresAt)}</span>
                      <span className={policy.level2Enabled ? 'text-sky-400' : ''}>
                        {policy.level2Enabled ? `Staging canary ${policy.canary.steps.join('/')}%` : 'Level 3 only (Draft PR)'}
                      </span>
                      {policy.protectedPaths.length > 0 && (
                        <span className="font-mono">protected: {policy.protectedPaths.join(', ')}</span>
                      )}
                      {policy.revokedAt && (
                        <span className="text-rose-400">
                          Revoked by {policy.revokedBy ?? 'admin'} · {formatDate(policy.revokedAt)}
                        </span>
                      )}
                    </div>
                  </div>

                  {policy.status === 'active' && (
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={!isOrgAdmin || revokingId === policy.id}
                      title={isOrgAdmin ? undefined : 'org_admin required'}
                      onClick={() => void handleRevoke(policy)}
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {revokingId === policy.id ? 'Revoking…' : 'Revoke'}
                    </Button>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
