import { useEffect, useState } from 'react';
import { Check, ShieldCheck, X } from 'lucide-react';
import {
  approvalsApi,
  parseSecurityApprovalResource,
  type SecurityApproval,
} from '@/shared/api/policiesApi';
import { shieldApi } from '@/shared/api/shieldApi';
import type { ContainmentAction } from '@contracts/index';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusPill } from '@/shared/ui/StatusPill';

function describeApprovalResource(approval: SecurityApproval): string {
  const resource = parseSecurityApprovalResource(approval.resource);
  return resource ? `${resource.githubRepo} · ${resource.branchName}` : 'Security PR request';
}

export function ApprovalsPage() {
  const showToast = useWorkforceStore((s) => s.showToast);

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

  const totalCount = containmentRequests.length + securityApprovals.length;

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
    </div>
  );
}
