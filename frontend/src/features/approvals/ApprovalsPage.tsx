import { useCallback, useEffect, useState } from 'react';
import { Check, RefreshCw, ShieldCheck, X } from 'lucide-react';
import {
  approvalsApi,
  parseSecurityApprovalResource,
  type SecurityApproval,
} from '@/shared/api/policiesApi';
import { shieldApi } from '@/shared/api/shieldApi';
import type { ContainmentAction } from '@contracts/index';
import { useAppStore } from '@/store/useAppStore';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { PageHeader } from '@/shared/ui/PageHeader';
import { SegmentedMeter } from '@/shared/ui/SegmentedMeter';
import { StatusPill } from '@/shared/ui/StatusPill';
import { LearnedArtifactApprovals } from './LearnedArtifactApprovals';
import { SkillVersionProposals } from './SkillVersionProposals';

function describeApprovalResource(approval: SecurityApproval): string {
  const resource = parseSecurityApprovalResource(approval.resource);
  return resource ? `${resource.githubRepo} · ${resource.branchName}` : 'Security PR request';
}

export function ApprovalsPage() {
  const showToast = useAppStore((s) => s.showToast);

  const [securityApprovals, setSecurityApprovals] = useState<SecurityApproval[]>([]);
  const [securityBusyIds, setSecurityBusyIds] = useState<Record<string, boolean>>({});
  const [containmentRequests, setContainmentRequests] = useState<ContainmentAction[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadApprovals = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    const errors: string[] = [];
    const [approvalsRes, containmentRes] = await Promise.allSettled([
      approvalsApi.list(),
      shieldApi.listPendingContainment(),
    ]);
    if (approvalsRes.status === 'fulfilled') {
      setSecurityApprovals(approvalsRes.value);
    } else {
      errors.push(
        approvalsRes.reason instanceof Error
          ? approvalsRes.reason.message
          : 'Failed to load PR approvals',
      );
    }
    if (containmentRes.status === 'fulfilled') {
      setContainmentRequests(containmentRes.value);
    } else {
      errors.push(
        containmentRes.reason instanceof Error
          ? containmentRes.reason.message
          : 'Failed to load containment requests',
      );
    }
    if (errors.length > 0) {
      setLoadError(errors.join(' · '));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadApprovals();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadApprovals]);

  async function handleSecurityDecision(
    approval: SecurityApproval,
    decision: 'approved' | 'rejected',
  ) {
    if (securityBusyIds[approval.id]) return;
    setSecurityBusyIds((prev) => ({ ...prev, [approval.id]: true }));
    try {
      const updated = await approvalsApi.decide(
        approval.id,
        decision,
        decision === 'rejected' ? 'Rejected via Approval Inbox' : undefined,
      );
      setSecurityApprovals((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
      const label = describeApprovalResource(approval);
      showToast(
        decision === 'approved'
          ? `Approved ${label} — Draft PR published.`
          : `Rejected ${label}.`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to decide PR approval.');
    } finally {
      setSecurityBusyIds((prev) => ({ ...prev, [approval.id]: false }));
    }
  }

  async function handleContainmentDecision(action: ContainmentAction, decision: 'approved' | 'rejected') {
    if (securityBusyIds[action.id]) return;
    setSecurityBusyIds((prev) => ({ ...prev, [action.id]: true }));
    try {
      await shieldApi.decideContainment(action.id, decision, decision === 'rejected' ? 'Rejected via Approval Inbox' : undefined);
      setContainmentRequests((prev) => prev.filter((a) => a.id !== action.id));
      showToast(decision === 'approved' ? `Gateway block ${action.rule.id} is now active.` : `Rejected gateway block ${action.rule.id}.`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to decide containment.');
    } finally {
      setSecurityBusyIds((prev) => ({ ...prev, [action.id]: false }));
    }
  }

  const pendingPrCount = securityApprovals.filter((a) => a.status === 'pending').length;
  const totalCount = containmentRequests.length + securityApprovals.length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Approvals"
        subtitle="Action-bound human authorization gates. One confirmed finding maps to one isolated worktree and one Draft PR."
        actions={
          <Button variant="secondary" onClick={() => void loadApprovals()} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'animate-spin' : undefined} /> Refresh
          </Button>
        }
      />

      {loadError && (
        <InlineAlert tone="warning" title="Unable to load all approval queues">
          {loadError}
        </InlineAlert>
      )}

      {/* Summary Strip Island */}
      <section className="af-island overflow-hidden">
        <div className="grid grid-cols-1 divide-y divide-dashed divide-[var(--border-subtle-strong)] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
          <div className="p-4">
            <div className="af-kpi-label">Pending Containment</div>
            <div className="mt-1.5 af-kpi-value text-amber-400">
              {loading ? '—' : containmentRequests.length}
            </div>
          </div>
          <div className="p-4">
            <div className="af-kpi-label">Pending Draft PRs</div>
            <div className="mt-1.5 af-kpi-value text-zinc-100">
              {loading ? '—' : pendingPrCount}
            </div>
          </div>
          <div className="p-4">
            <div className="af-kpi-label">Total Logged Requests</div>
            <div className="mt-1.5 af-kpi-value text-zinc-200">
              {loading ? '—' : totalCount}
            </div>
          </div>
        </div>
      </section>

      <LearnedArtifactApprovals />
      <SkillVersionProposals />

      {totalCount === 0 && (
        <EmptyState
          icon={<ShieldCheck className="h-5 w-5" />}
          title="No pending operational approvals"
          description="Requests requiring human authorization before remote Git mutations or privileged actions will appear here."
        />
      )}

      {/* Containment (level 1): gateway block rules wait for a human before they block anything */}
      {containmentRequests.length > 0 && (
        <section className="af-island p-5" data-testid="containment-requests">
          <div className="mb-3 flex items-center justify-between border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
            <h2 className="text-xs font-semibold text-zinc-100">
              Containment Requests ({containmentRequests.length})
            </h2>
            <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 text-[0.7rem] text-zinc-400">
              Level 1 Gateway Arming
            </span>
          </div>
          <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)]">
            {containmentRequests.map((action) => (
              <article key={action.id} className="flex flex-wrap items-start justify-between gap-4 py-4 first:pt-1 last:pb-1">
                <div className="min-w-0 flex-1 space-y-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-semibold text-zinc-100">{action.rule.description}</span>
                    <StatusPill status={action.status} />
                  </div>
                  <div className="font-mono text-[0.75rem] text-zinc-400">
                    {action.targetId} · {action.rule.method ?? 'ANY'} {action.rule.path} · incident {action.incidentId} · expires {new Date(action.expiresAt).toLocaleString()}
                  </div>
                  {action.review && (
                    <div
                      data-testid="containment-approval-review"
                      className="af-subcard space-y-2 px-3.5 py-2.5 text-[0.75rem] text-zinc-300"
                    >
                      <div>
                        <span className="font-medium text-zinc-200">Containment reviewer:</span>{' '}
                        Est. FP{' '}
                        <span className="font-mono tabular-nums text-emerald-400">
                          {(action.review.falsePositiveRate * 100).toFixed(1)}%
                        </span>{' '}
                        ({action.review.matchedLegitRequests}/{action.review.sampledLegitRequests} legit)
                        {action.review.rationale ? ` — ${action.review.rationale}` : ''}
                      </div>
                      <SegmentedMeter
                        value={Math.max(0, Math.round((1 - action.review.falsePositiveRate) * 100))}
                        segments={20}
                        tone={action.review.falsePositiveRate <= 0.01 ? 'emerald' : 'amber'}
                        compact
                      />
                    </div>
                  )}
                </div>
                <div className="flex gap-2">
                  <Button variant="primary" disabled={Boolean(securityBusyIds[action.id])} onClick={() => void handleContainmentDecision(action, 'approved')}>
                    <Check className="h-3.5 w-3.5" /> Approve block
                  </Button>
                  <Button variant="ghost" disabled={Boolean(securityBusyIds[action.id])} onClick={() => void handleContainmentDecision(action, 'rejected')}>
                    <X className="h-3.5 w-3.5" /> Reject
                  </Button>
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      {/* Security PR Approval Requests */}
      {securityApprovals.length > 0 && (
        <section className="af-island p-5">
          <div className="mb-3 flex items-center justify-between border-b border-dashed border-[var(--border-subtle-strong)] pb-3">
            <h2 className="text-xs font-semibold text-zinc-100">
              Security PR Requests ({securityApprovals.length})
            </h2>
            <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-2.5 py-0.5 text-[0.7rem] text-zinc-400">
              Single-Use Action Fingerprints
            </span>
          </div>

          <div className="divide-y divide-dashed divide-[var(--border-subtle-strong)]">
            {securityApprovals.map((apr) => {
              const isBusy = Boolean(securityBusyIds[apr.id]);
              const resource = parseSecurityApprovalResource(apr.resource);
              const shortDiff = resource ? `${resource.diffSha256.slice(0, 12)}` : 'unknown';

              return (
                <article
                  key={apr.id}
                  className="af-row-capsule flex flex-wrap items-start justify-between gap-4 px-3 py-4"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-xs font-semibold text-zinc-100">
                        {describeApprovalResource(apr)}
                      </span>
                      <StatusPill status={apr.status} />
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.75rem] text-zinc-400">
                      <span>
                        Requested by: <span className="font-mono text-zinc-300">{apr.requestedBy}</span>
                      </span>
                      <span
                        title={
                          resource?.policyId
                            ? `Policy ${resource.policyId} matched but required human approval`
                            : 'No active remediation policy covers this finding'
                        }
                      >
                        Mode: <span className="text-zinc-300">human approval</span>
                      </span>
                      <span className="font-mono" title={resource?.diffSha256}>
                        diff {shortDiff}
                      </span>
                      <span className="font-mono" title={apr.actionFingerprint}>
                        fp {apr.actionFingerprint.slice(0, 12)}
                      </span>
                    </div>

                    {apr.decisionReason && (
                      <p className="text-xs text-zinc-400">{apr.decisionReason}</p>
                    )}
                  </div>

                  {apr.status === 'pending' && (
                    <div className="flex shrink-0 items-center gap-2">
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void handleSecurityDecision(apr, 'rejected')}
                      >
                        <X className="h-3.5 w-3.5" />
                        Reject
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        disabled={isBusy}
                        onClick={() => void handleSecurityDecision(apr, 'approved')}
                      >
                        <Check className="h-3.5 w-3.5" />
                        Approve & Open Draft PR
                      </Button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}
      <LearnedArtifactApprovals />
      <SkillVersionProposals />
    </div>
  );
}
