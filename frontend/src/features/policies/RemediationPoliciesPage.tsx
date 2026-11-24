import { useEffect, useState, type FormEvent } from 'react';
import { FileCheck2, GitBranch, Lock, XCircle } from 'lucide-react';
import type { RemediationPolicy } from '@contracts/index';
import { policiesApi, type SecurityTargetSummary } from '@/shared/api/policiesApi';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { Button } from '@/shared/ui/Button';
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

const INPUT_CLASS =
  'h-8 w-full rounded-md border border-zinc-800 bg-[#09090b] px-2.5 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600';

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
        subtitle="Authorize control-plane Draft PR publishing per repository. Auto-merge is permanently blocked (hard_deny)."
      />

      {/* Sign Policy Form */}
      <section className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800/80 pb-3">
          <h2 className="text-xs font-semibold text-zinc-100">Sign Draft-PR Policy</h2>
          <span className="inline-flex items-center gap-1.5 text-[0.75rem] text-zinc-400">
            <Lock className="h-3 w-3 text-emerald-400" />
            Allowed action: <span className="font-mono text-zinc-200">open_draft_pr</span> only
          </span>
        </div>

        <form onSubmit={handleSign} className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-4">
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
              className="h-8 w-full cursor-not-allowed rounded-md border border-zinc-800/70 bg-zinc-950/60 px-2.5 font-mono text-xs text-zinc-500 outline-none"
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

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800/80 pt-3 md:col-span-2 lg:col-span-4">
            <p className="text-[0.75rem] text-zinc-500">
              Requires active branch protection with review enforcement on the base branch;
              otherwise findings fall back to human approval.
            </p>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Signing…' : 'Sign Policy'}
            </Button>
          </div>
        </form>
      </section>

      {/* Policies List */}
      <section className="space-y-2.5">
        <h2 className="text-xs font-semibold text-zinc-300">
          Signed Policies ({policies.length})
        </h2>

        {loading ? (
          <div className="rounded-lg border border-zinc-800 bg-[#111114] p-6 text-xs text-zinc-500">
            Loading remediation policies…
          </div>
        ) : policies.length === 0 ? (
          <EmptyState
            icon={<FileCheck2 className="h-5 w-5" />}
            title="No remediation policies signed"
            description="Sign a policy above to allow verified fixes to open Draft PRs automatically when branch protection is enabled."
          />
        ) : (
          <div className="divide-y divide-zinc-800/80 overflow-hidden rounded-lg border border-zinc-800 bg-[#111114]">
            {policies.map((policy) => (
              <article
                key={policy.id}
                className="flex flex-wrap items-center justify-between gap-4 px-4 py-3.5"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <span className="font-mono text-xs font-medium text-zinc-100">
                      {policy.githubRepo}
                    </span>
                    <StatusPill status={policy.status} />
                    <span className="font-mono text-[0.75rem] text-zinc-500">{policy.targetId}</span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.75rem] text-zinc-500">
                    <span className="inline-flex items-center gap-1 font-mono text-zinc-400">
                      <GitBranch className="h-3 w-3 text-zinc-500" />
                      {policy.branchPrefix}*
                    </span>
                    <span>Signed by {policy.signedBy}</span>
                    <span className="tabular-nums">Expires {formatDate(policy.expiresAt)}</span>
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
                    disabled={revokingId === policy.id}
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
  );
}
