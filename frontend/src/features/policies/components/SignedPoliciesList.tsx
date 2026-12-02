import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { StatusPill } from '@/shared/ui/StatusPill';
import { type RemediationPolicy } from '@contracts/index';
import { FileCheck2, GitBranch, XCircle } from 'lucide-react';

interface SignedPoliciesListProps {
  policies: {
    id: string;
    orgId: string;
    targetId: string;
    githubRepo: string;
    allowedAction: "open_draft_pr";
    branchPrefix: "antflow/fix-";
    requiredChecks: string[];
    status: "active" | "expired" | "revoked";
    signedBy: string;
    signedAt: string;
    expiresAt: string;
    revokedAt: string | null;
    revokedBy: string | null;
    level2Enabled: boolean;
    protectedPaths: string[];
    canary: {
      steps: number[];
      holdSeconds: number;
      minRequestsPerStep: number;
      maxStepSeconds: number;
      thresholds: { max5xxDeltaPct: number; maxP95Ratio: number; minP95DeltaMs: number; maxBusinessSuccessDropPct: number; };
    };
  }[];
  loading: boolean;
  formatDate: (iso: string | null | undefined) => string;
  isOrgAdmin: boolean;
  revokingId: string | null;
  handleRevoke: (policy: RemediationPolicy) => Promise<void>;
}

export function SignedPoliciesList({ policies, loading, formatDate, isOrgAdmin, revokingId, handleRevoke }: SignedPoliciesListProps) {
  return (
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
  );
}
