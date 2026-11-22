import { useEffect, useState, type FormEvent } from 'react';
import { FileCheck2, GitBranch, Lock, ShieldAlert, XCircle } from 'lucide-react';
import type { RemediationPolicy } from '@contracts/index';
import { policiesApi, type SecurityTargetSummary } from '@/shared/api/policiesApi';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { EmptyState } from '@/shared/ui/EmptyState';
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

export function RemediationPoliciesPage() {
  const showToast = useWorkforceStore((s) => s.showToast);

  const [policies, setPolicies] = useState<RemediationPolicy[]>([]);
  const [targets, setTargets] = useState<SecurityTargetSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);

  const [targetId, setTargetId] = useState('');
  const [githubRepo, setGithubRepo] = useState('');
  const [expiresAtLocal, setExpiresAtLocal] = useState(defaultExpiresAtLocal);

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

    setSubmitting(true);
    try {
      const created = await policiesApi.sign({
        targetId: trimmedTarget,
        githubRepo: trimmedRepo,
        branchPrefix: 'antflow/fix-',
        expiresAt: parsedDate.toISOString(),
      });
      setPolicies((prev) => [created, ...prev]);
      showToast(`Signed Draft-PR policy for ${created.githubRepo}.`);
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
    <div className="space-y-6">
      <PageHeader
        title="Remediation Policies"
        subtitle="Authorize control-plane auto-opening of Draft PRs per repository. Auto-merge is permanently disabled (hard_deny)."
      />

      {/* Sign Policy Form */}
      <section className="rounded-2xl border border-[#2d4163] bg-[#0e1729] p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileCheck2 className="h-4 w-4 text-[#5a8dee]" />
            <h2 className="text-sm font-semibold text-[#edf3ff]">Sign New Draft-PR Policy</h2>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
            <Lock className="h-3 w-3" />
            Allowed action: open_draft_pr only
          </span>
        </div>

        <form onSubmit={handleSign} className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          <label className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[#9cc2ff]">Target ID</span>
            {targets.length > 0 ? (
              <select
                value={targetId}
                onChange={(e) => handleTargetChange(e.target.value)}
                className="w-full rounded-lg border border-[#2d4163] bg-[#09101d] px-3 py-2 text-xs text-[#edf3ff] outline-none focus:border-[#5a8dee]"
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
                className="w-full rounded-lg border border-[#2d4163] bg-[#09101d] px-3 py-2 text-xs text-[#edf3ff] placeholder-[#526583] outline-none focus:border-[#5a8dee]"
              />
            )}
          </label>

          <label className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[#9cc2ff]">
              GitHub Repository (owner/repo)
            </span>
            <input
              type="text"
              value={githubRepo}
              onChange={(e) => setGithubRepo(e.target.value)}
              placeholder="org/minibank-mobile"
              className="w-full rounded-lg border border-[#2d4163] bg-[#09101d] px-3 py-2 font-mono text-xs text-[#edf3ff] placeholder-[#526583] outline-none focus:border-[#5a8dee]"
            />
          </label>

          <label className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[#9cc2ff]">Branch Prefix</span>
            <input
              type="text"
              value="antflow/fix-"
              readOnly
              className="w-full cursor-not-allowed rounded-lg border border-[#1d2d4a] bg-[#0a1324] px-3 py-2 font-mono text-xs text-[#8c9eb6] outline-none"
            />
          </label>

          <label className="space-y-1.5">
            <span className="block text-[11px] font-medium text-[#9cc2ff]">Expires At</span>
            <input
              type="datetime-local"
              value={expiresAtLocal}
              onChange={(e) => setExpiresAtLocal(e.target.value)}
              className="w-full rounded-lg border border-[#2d4163] bg-[#09101d] px-3 py-2 text-xs text-[#edf3ff] outline-none focus:border-[#5a8dee]"
            />
          </label>

          <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-2 lg:col-span-4">
            <p className="flex items-center gap-1.5 text-[11px] text-[#8c9eb6]">
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-300" />
              Requires active branch protection with review enforcement on the target branch; otherwise findings fall back to human approval.
            </p>
            <button
              type="submit"
              disabled={submitting}
              className="rounded-lg bg-[#2e66d6] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#3d76e8] disabled:opacity-50"
            >
              {submitting ? 'Signing…' : 'Sign Policy'}
            </button>
          </div>
        </form>
      </section>

      {/* Policies List */}
      <section className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[#9cc2ff]">
          Signed Policies ({policies.length})
        </h2>

        {loading ? (
          <div className="rounded-2xl border border-[#1d2d4a] bg-[#0e1729] p-6 text-xs text-[#8c9eb6]">
            Loading remediation policies…
          </div>
        ) : policies.length === 0 ? (
          <EmptyState
            icon={<FileCheck2 className="h-6 w-6 text-[#5a8dee]" />}
            title="No remediation policies signed"
            description="Sign a policy above to allow verified fixes to open Draft PRs automatically when branch protection is enabled."
          />
        ) : (
          <div className="space-y-3">
            {policies.map((policy) => (
              <article
                key={policy.id}
                className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#2d4163] bg-[#0e1729] p-4"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-[#edf3ff]">
                      {policy.githubRepo}
                    </span>
                    <StatusPill status={policy.status} />
                    <span className="rounded bg-[#16243d] px-2 py-0.5 font-mono text-[10px] text-[#9cc2ff]">
                      {policy.targetId}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#8c9eb6]">
                    <span className="inline-flex items-center gap-1 font-mono">
                      <GitBranch className="h-3 w-3 text-[#5a8dee]" />
                      {policy.branchPrefix}*
                    </span>
                    <span>Signed by: {policy.signedBy}</span>
                    <span>Expires: {formatDate(policy.expiresAt)}</span>
                    {policy.revokedAt && (
                      <span className="text-rose-300">
                        Revoked by {policy.revokedBy ?? 'admin'} at {formatDate(policy.revokedAt)}
                      </span>
                    )}
                  </div>
                </div>

                {policy.status === 'active' && (
                  <button
                    type="button"
                    disabled={revokingId === policy.id}
                    onClick={() => handleRevoke(policy)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    {revokingId === policy.id ? 'Revoking…' : 'Revoke'}
                  </button>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
