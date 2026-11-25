import { useEffect, useState } from 'react';
import { Check, ExternalLink, GitBranch, ShieldCheck, X } from 'lucide-react';
import {
  approvalsApi,
  parseSecurityApprovalResource,
  type SecurityApproval,
} from '@/shared/api/policiesApi';
import { securityApi, type FindingApprovalDto } from '@/shared/api/securityApi';
import { shieldApi } from '@/shared/api/shieldApi';
import type { ContainmentAction } from '@contracts/index';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { Avatar } from '@/shared/ui/Avatar';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusPill } from '@/shared/ui/StatusPill';

function describeApprovalResource(approval: SecurityApproval): string {
  const resource = parseSecurityApprovalResource(approval.resource);
  return resource ? `${resource.githubRepo} · ${resource.branchName}` : 'Security PR request';
}

export function ApprovalsPage() {
  const approvals = useWorkforceStore((s) => s.approvals);
  const workers = useWorkforceStore((s) => s.workers);
  const decideApproval = useWorkforceStore((s) => s.decideApproval);
  const findingApprovals = useWorkforceStore((s) => s.security.findingApprovals);
  const applyApprovalDecisionResult = useWorkforceStore(
    (s) => s.applyApprovalDecisionResult,
  );
  const showToast = useWorkforceStore((s) => s.showToast);

  const [busyIds, setBusyIds] = useState<Record<string, boolean>>({});
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [securityApprovals, setSecurityApprovals] = useState<SecurityApproval[]>([]);
  const [securityBusyIds, setSecurityBusyIds] = useState<Record<string, boolean>>({});
  const [containmentRequests, setContainmentRequests] = useState<ContainmentAction[]>([]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await approvalsApi.list();
        if (!cancelled) setSecurityApprovals(list);
      } catch {
        // Ignore when backend session is not active
      }
      try {
        const pending = await shieldApi.listPendingContainment();
        if (!cancelled) setContainmentRequests(pending);
      } catch {
        // Ignore when backend session is not active
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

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

  async function handleFindingDecision(
    approval: FindingApprovalDto,
    decision: 'approve' | 'reject',
    reason?: string,
  ) {
    if (busyIds[approval.id]) return;
    if (decision === 'reject' && !reason?.trim()) {
      showToast('A rejection reason is required for audit_events.');
      return;
    }

    setBusyIds((prev) => ({ ...prev, [approval.id]: true }));
    try {
      const trimmedReason = reason?.trim() || undefined;
      const res = await securityApi.submitApprovalDecision(approval.id, {
        decision,
        reason: trimmedReason,
      });

      applyApprovalDecisionResult(
        res,
        decision === 'reject' ? trimmedReason : undefined,
      );

      if (decision === 'approve') {
        showToast(
          res.prUrl
            ? `Draft PR #${res.prNumber ?? ''} opened for ${approval.findingId}`
            : `Approved ${approval.findingId} (${res.prMode})`,
        );
      } else {
        setRejectingId(null);
        setRejectReason('');
        showToast(`Rejected ${approval.findingId} and recorded audit reason.`);
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? err.message
          : 'Failed to submit approval decision.',
      );
    } finally {
      setBusyIds((prev) => ({ ...prev, [approval.id]: false }));
    }
  }

  const totalCount = containmentRequests.length + securityApprovals.length + findingApprovals.length + approvals.length;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Approvals"
        subtitle="Action-bound human authorization gates. One confirmed finding maps to one isolated worktree and one Draft PR."
      />

      {totalCount === 0 && (
        <EmptyState
          icon={<ShieldCheck className="h-5 w-5" />}
          title="No pending approvals"
          description="Requests requiring human authorization before remote Git mutations or privileged actions will appear here."
        />
      )}

      {/* Containment (level 1): gateway block rules wait for a human before they block anything */}
      {containmentRequests.length > 0 && (
        <section className="space-y-2.5" data-testid="containment-requests">
          <h2 className="text-xs font-semibold text-zinc-300">Containment Requests ({containmentRequests.length})</h2>
          <div className="divide-y divide-zinc-800/80 overflow-hidden rounded-lg border border-zinc-800 bg-[#111114]">
            {containmentRequests.map((action) => (
              <article key={action.id} className="flex flex-wrap items-start justify-between gap-4 px-4 py-3.5">
                <div className="min-w-0 space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-medium text-zinc-100">{action.rule.description}</span>
                    <StatusPill status={action.status} />
                  </div>
                  <div className="font-mono text-[0.75rem] text-zinc-500">
                    {action.targetId} · {action.rule.method ?? 'ANY'} {action.rule.path} · incident {action.incidentId} · expires {new Date(action.expiresAt).toLocaleString()}
                  </div>
                  {action.review && (
                    <div
                      data-testid="containment-approval-review"
                      className="rounded border border-zinc-800/80 bg-[#09090b] px-2.5 py-1.5 text-[0.75rem] text-zinc-300"
                    >
                      <span className="font-medium text-zinc-200">Containment Officer:</span>{' '}
                      Est. FP{' '}
                      <span className="font-mono tabular-nums text-emerald-400">
                        {(action.review.falsePositiveRate * 100).toFixed(1)}%
                      </span>{' '}
                      ({action.review.matchedLegitRequests}/{action.review.sampledLegitRequests} legit)
                      {action.review.rationale ? ` — ${action.review.rationale}` : ''}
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
        <section className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold text-zinc-300">
              Security PR Requests ({securityApprovals.length})
            </h2>
          </div>

          <div className="divide-y divide-zinc-800/80 overflow-hidden rounded-lg border border-zinc-800 bg-[#111114]">
            {securityApprovals.map((apr) => {
              const isBusy = Boolean(securityBusyIds[apr.id]);
              const resource = parseSecurityApprovalResource(apr.resource);
              const shortDiff = resource ? `${resource.diffSha256.slice(0, 12)}` : 'unknown';

              return (
                <article
                  key={apr.id}
                  className="flex flex-wrap items-start justify-between gap-4 px-4 py-3.5"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="font-mono text-xs font-medium text-zinc-100">
                        {describeApprovalResource(apr)}
                      </span>
                      <StatusPill status={apr.status} />
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[0.75rem] text-zinc-500">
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

      {/* Per-Finding Audit Approval Gates */}
      {findingApprovals.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-xs font-semibold text-zinc-300">
            Per-Finding Approval Gates ({findingApprovals.length})
          </h2>

          <div className="space-y-3">
            {findingApprovals.map((apr) => {
              const isBusy = Boolean(busyIds[apr.id]);
              const isRejectOpen = rejectingId === apr.id;

              return (
                <article
                  key={apr.id}
                  className="space-y-3 rounded-lg border border-zinc-800 bg-[#111114] p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs text-zinc-400">{apr.findingId}</span>
                        <h3 className="text-xs font-semibold text-zinc-100">
                          {apr.findingTitle}
                        </h3>
                        <StatusPill status={apr.status} />
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[0.75rem] text-zinc-500">
                        <span className="inline-flex items-center gap-1">
                          <GitBranch className="h-3 w-3 text-zinc-500" />
                          {apr.branchName}
                        </span>
                        <span title={apr.actionFingerprint}>
                          sha256 {apr.actionFingerprint.slice(0, 12)}
                        </span>
                        <span>{apr.prMode}</span>
                      </div>
                    </div>

                    {apr.status === 'pending' && (
                      <div className="flex shrink-0 items-center gap-2">
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => {
                            setRejectingId(isRejectOpen ? null : apr.id);
                            setRejectReason('');
                          }}
                        >
                          <X className="h-3.5 w-3.5" />
                          Reject
                        </Button>
                        <Button
                          variant="primary"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleFindingDecision(apr, 'approve')}
                        >
                          <Check className="h-3.5 w-3.5" />
                          {isBusy
                            ? 'Processing…'
                            : apr.prMode === 'github_sandbox_draft_pr'
                              ? 'Approve & Open Draft PR'
                              : 'Approve & Export .patch'}
                        </Button>
                      </div>
                    )}
                  </div>

                  {apr.pocSummary && (
                    <div className="rounded-md border border-zinc-800 border-l-2 border-l-emerald-400 bg-[#09090b] px-3 py-2 text-xs text-zinc-300">
                      <span className="font-medium text-zinc-100">Dual Oracle: </span>
                      {apr.pocSummary}
                    </div>
                  )}

                  {(apr.unifiedDiff || (apr.advisoryReviews && apr.advisoryReviews.length > 0)) && (
                    <details className="rounded-md border border-zinc-800/80 bg-[#09090b]">
                      <summary className="cursor-pointer px-3 py-2 text-[0.75rem] font-medium text-zinc-400 hover:text-zinc-200">
                        Inspect patch diff &amp; advisory reviews
                      </summary>
                      <div className="space-y-3 border-t border-zinc-800/80 p-3">
                        {apr.unifiedDiff && (
                          <pre className="max-h-56 overflow-auto font-mono text-[0.75rem] text-zinc-300">
                            {apr.unifiedDiff}
                          </pre>
                        )}
                        {apr.advisoryReviews && apr.advisoryReviews.length > 0 && (
                          <div className="space-y-2">
                            {apr.advisoryReviews.map((rev, idx) => (
                              <div
                                key={`${rev.workerDisplayName}-${idx}`}
                                className="rounded border border-zinc-800 bg-[#111114] px-3 py-2 text-xs"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <strong className="font-medium text-zinc-200">
                                    {rev.workerDisplayName}
                                  </strong>
                                  <span className="font-mono text-[0.6875rem] text-emerald-400">
                                    {rev.verdict} · {rev.focusPolicyRef}
                                  </span>
                                </div>
                                <p className="mt-1 text-[0.75rem] text-zinc-400">
                                  {rev.summaryMarkdown}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </details>
                  )}

                  {apr.status === 'pending' && isRejectOpen && (
                    <div className="disclosure-enter flex flex-col gap-2 rounded-md border border-rose-500/30 bg-[#09090b] p-3 sm:flex-row">
                      <input
                        type="text"
                        value={rejectReason}
                        onChange={(e) => setRejectReason(e.target.value)}
                        placeholder="Mandatory rejection reason for audit_events…"
                        className="h-8 flex-1 rounded-md border border-zinc-800 bg-[#111114] px-3 text-xs text-zinc-100 placeholder:text-zinc-500 outline-none focus:border-zinc-600"
                      />
                      <Button
                        variant="danger-solid"
                        size="sm"
                        disabled={isBusy || !rejectReason.trim()}
                        onClick={() =>
                          void handleFindingDecision(apr, 'reject', rejectReason)
                        }
                      >
                        Confirm Reject
                      </Button>
                    </div>
                  )}

                  {apr.status !== 'pending' && (
                    <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-400">
                      {apr.prUrl && apr.prMode === 'github_sandbox_draft_pr' && (
                        <a
                          href={apr.prUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-zinc-200 hover:text-white hover:underline"
                        >
                          Open GitHub Draft PR #{apr.prNumber}
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      )}
                      {apr.rejectionReason && (
                        <span className="text-rose-400">Rejected: {apr.rejectionReason}</span>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Workspace / Demo Approvals */}
      {approvals.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-xs font-semibold text-zinc-300">
            Workspace Requests ({approvals.length})
          </h2>

          <div className="divide-y divide-zinc-800/80 overflow-hidden rounded-lg border border-zinc-800 bg-[#111114]">
            {approvals.map((approval) => {
              const worker = workers.find((w) => w.id === approval.workerId);
              return (
                <article
                  key={approval.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-start"
                >
                  <Avatar
                    initials={worker?.initials ?? 'DW'}
                    color={worker?.accentColor ?? 'purple'}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-xs font-semibold text-zinc-100">{approval.title}</h3>
                        <StatusPill status={approval.state} />
                      </div>
                      {approval.state === 'pending' && (
                        <div className="flex items-center gap-2">
                          <Button
                            variant="danger"
                            size="xs"
                            onClick={() => decideApproval(approval.id, 'rejected')}
                          >
                            <X className="h-3 w-3" />
                            Reject
                          </Button>
                          <Button
                            variant="primary"
                            size="xs"
                            onClick={() => decideApproval(approval.id, 'approved')}
                          >
                            <Check className="h-3 w-3" />
                            Approve demo
                          </Button>
                        </div>
                      )}
                    </div>

                    <p className="text-xs leading-relaxed text-zinc-400">
                      {approval.description}
                    </p>

                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-[0.75rem] text-zinc-500">
                      <span>{worker?.name ?? 'Worker'}</span>
                      <span className="font-mono">{approval.toolName}</span>
                      <span>Risk: {approval.riskLevel}</span>
                      <span>{approval.resourceScope.join(', ')}</span>
                    </div>

                    {approval.state !== 'pending' && (
                      <p className="text-[0.75rem] text-zinc-500">
                        Recorded in local preview state only.
                      </p>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
