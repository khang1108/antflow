import { useEffect, useState } from 'react';
import {
  Check,
  ExternalLink,
  GitBranch,
  KeyRound,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  approvalsApi,
  parseSecurityApprovalResource,
  type SecurityApproval,
} from '@/shared/api/policiesApi';
import { securityApi, type FindingApprovalDto } from '@/shared/api/securityApi';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { Avatar } from '@/shared/ui/Avatar';
import { EmptyState } from '@/shared/ui/EmptyState';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusPill } from '@/shared/ui/StatusPill';

function describeApprovalResource(approval: SecurityApproval): string {
  const resource = parseSecurityApprovalResource(approval.resource);
  return resource ? `${resource.githubRepo} · ${resource.branchName}` : 'security PR request';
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

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const list = await approvalsApi.list();
        if (!cancelled) setSecurityApprovals(list);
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

  const totalCount = securityApprovals.length + findingApprovals.length + approvals.length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Approval inbox"
        subtitle="Action-bound human approval gates — 1 confirmed finding = 1 isolated worktree = 1 independent Draft PR."
      />

      {/* Security PR Approval Requests (B10 / F3) */}
      {securityApprovals.length > 0 && (
        <section className="space-y-3.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#9cc2ff]">
            Security PR Approval Requests ({securityApprovals.length})
          </h2>
          {securityApprovals.map((apr) => {
            const isBusy = Boolean(securityBusyIds[apr.id]);
            const resource = parseSecurityApprovalResource(apr.resource);
            const shortDiff = resource ? `${resource.diffSha256.slice(0, 12)}…` : 'unknown';

            return (
              <article
                key={apr.id}
                className="space-y-3 rounded-2xl border border-[#2d4163] bg-[#0e1729] p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#1d3154] px-2 py-0.5 font-mono text-xs font-semibold text-[#9cc2ff]">
                        {describeApprovalResource(apr)}
                      </span>
                      <span
                        className="rounded bg-[#16243d] px-2 py-0.5 font-mono text-[10px] text-[#b4c6e0]"
                        title={
                          resource?.policyId
                            ? `Policy ${resource.policyId} matched but was not eligible for auto-publish`
                            : 'No active remediation policy covers this finding'
                        }
                      >
                        publishMode: human_approval
                      </span>
                      <StatusPill status={apr.status} />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-[#8c9eb6]">
                      <span className="font-mono" title={resource?.diffSha256}>
                        diffSha256: {shortDiff}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono" title={apr.actionFingerprint}>
                        <KeyRound className="h-3.5 w-3.5 text-amber-300" />
                        fingerprint: {apr.actionFingerprint.slice(0, 16)}…
                      </span>
                    </div>
                    {apr.decisionReason && (
                      <p className="mt-1.5 text-xs text-[#9cb0cc]">{apr.decisionReason}</p>
                    )}
                  </div>

                  {apr.status === 'pending' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSecurityDecision(apr, 'approved')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Approve & Open Draft PR
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleSecurityDecision(apr, 'rejected')}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-200 transition hover:bg-rose-500/20 disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </section>
      )}

      {/* Per-Finding AntFlow Approval Cards (U07) */}
      {findingApprovals.length > 0 && (
        <section className="space-y-3.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[#9cc2ff]">
            AntFlow Per-Finding Approval Gates ({findingApprovals.length})
          </h2>
          {findingApprovals.map((apr) => {
            const isBusy = Boolean(busyIds[apr.id]);
            const isRejectOpen = rejectingId === apr.id;

            return (
              <article
                key={apr.id}
                className="space-y-3 rounded-2xl border border-[#2d4163] bg-[#0e1729] p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded bg-[#1d3154] px-2 py-0.5 font-mono text-xs font-semibold text-[#9cc2ff]">
                        {apr.findingId}
                      </span>
                      <h3 className="text-sm font-semibold text-[#edf3ff]">
                        {apr.findingTitle}
                      </h3>
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-[#8c9eb6]">
                      <span className="inline-flex items-center gap-1 font-mono">
                        <GitBranch className="h-3.5 w-3.5 text-[#5a8dee]" />
                        {apr.branchName}
                      </span>
                      <span className="inline-flex items-center gap-1 font-mono">
                        <KeyRound className="h-3.5 w-3.5 text-amber-300" />
                        SHA-256: {apr.actionFingerprint.slice(0, 16)}…
                      </span>
                      <span className="rounded bg-[#16243d] px-2 py-0.5 font-mono text-[10px] text-[#b4c6e0]">
                        {apr.prMode}
                      </span>
                    </div>
                  </div>
                  <StatusPill status={apr.status} />
                </div>

                {apr.pocSummary && (
                  <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-200">
                    <strong className="mr-1.5 font-semibold">Dual Oracle:</strong>
                    {apr.pocSummary}
                  </div>
                )}

                {apr.unifiedDiff && (
                  <pre className="max-h-48 overflow-auto rounded-lg border border-[#23324d] bg-[#080f1c] p-3 font-mono text-[11px] text-[#c7d6ec]">
                    {apr.unifiedDiff}
                  </pre>
                )}

                {apr.advisoryReviews && apr.advisoryReviews.length > 0 && (
                  <div className="space-y-1.5">
                    {apr.advisoryReviews.map((rev, idx) => (
                      <div
                        key={`${rev.workerDisplayName}-${idx}`}
                        className="rounded-lg border border-[#293d5e] bg-[#13223b] px-3 py-2 text-xs text-[#cfe0fa]"
                      >
                        <strong className="text-[#9cc2ff]">
                          {rev.workerDisplayName}
                        </strong>{' '}
                        <span className="font-mono text-[10px] text-emerald-300">
                          [{rev.verdict} · {rev.focusPolicyRef}]
                        </span>
                        <p className="mt-1 text-[11px] text-[#a9bddb]">
                          {rev.summaryMarkdown}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {apr.status === 'pending' ? (
                  <div className="space-y-2.5 pt-1">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleFindingDecision(apr, 'approve')}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#4d84ff] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#3c73f0] disabled:opacity-50"
                      >
                        <Check className="h-3.5 w-3.5" />
                        {isBusy
                          ? 'Processing…'
                          : apr.prMode === 'github_sandbox_draft_pr'
                            ? 'Approve & Open Draft PR'
                            : 'Approve & Export .patch'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => {
                          setRejectingId(isRejectOpen ? null : apr.id);
                          setRejectReason('');
                        }}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#6d3c4b] bg-[#121e34] px-3.5 py-2 text-xs font-semibold text-[#ffc2c8] hover:bg-[#3a2430] disabled:opacity-50"
                      >
                        <X className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    </div>

                    {isRejectOpen && (
                      <div className="flex flex-col gap-2 rounded-lg border border-[#4a2b36] bg-[#1a1118] p-3 sm:flex-row">
                        <input
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="Mandatory rejection reason for audit_events…"
                          className="flex-1 rounded-lg border border-[#52303c] bg-[#0e0a0e] px-3 py-1.5 text-xs text-white outline-none focus:border-rose-400"
                        />
                        <button
                          type="button"
                          disabled={isBusy || !rejectReason.trim()}
                          onClick={() =>
                            void handleFindingDecision(apr, 'reject', rejectReason)
                          }
                          className="rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                        >
                          Confirm Reject
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-3 text-xs text-[#9bacbf]">
                    {apr.prUrl && apr.prMode === 'github_sandbox_draft_pr' && (
                      <a
                        href={apr.prUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-[#7cb0ff] hover:underline"
                      >
                        Open GitHub Draft PR #{apr.prNumber}
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                    )}
                    {apr.rejectionReason && (
                      <span className="text-rose-300">
                        Rejected: {apr.rejectionReason}
                      </span>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </section>
      )}

      {/* Existing Generic Workspace Approvals */}
      {totalCount === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="h-5 w-5" />}
          title="No pending approvals"
          description="Requests requiring human authorization will appear here."
        />
      ) : approvals.length > 0 ? (
        <div className="space-y-3">
          {approvals.map((approval) => {
            const worker = workers.find((w) => w.id === approval.workerId);
            return (
              <article
                key={approval.id}
                className="flex flex-col gap-4 rounded-[13px] border border-[#26344c] bg-[#0e1729] p-5 sm:flex-row sm:items-start"
              >
                <Avatar
                  initials={worker?.initials ?? 'DW'}
                  color={worker?.accentColor ?? 'purple'}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-[#edf3ff]">
                      {approval.title}
                    </h3>
                    <StatusPill status={approval.state} />
                  </div>

                  <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-[#7f92ad]">
                    <span>Requested by {worker?.name ?? 'Worker'}</span>
                    <span className="font-mono">{approval.sessionId}</span>
                    <span>Tool: {approval.toolName}</span>
                    <span>Risk: {approval.riskLevel}</span>
                    <span>{approval.resourceScope.join(' · ')}</span>
                  </div>

                  <p className="mt-2.5 text-xs leading-relaxed text-[#a5b6cc]">
                    {approval.description}
                  </p>

                  {approval.state === 'pending' ? (
                    <div className="mt-3.5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => decideApproval(approval.id, 'approved')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#a28cff] bg-[#a28cff] px-3 py-1.5 text-[11px] font-semibold text-[#141329] hover:bg-[#b4a4ff]"
                      >
                        <Check className="h-3.5 w-3.5" />
                        Approve demo
                      </button>
                      <button
                        type="button"
                        onClick={() => decideApproval(approval.id, 'rejected')}
                        className="inline-flex items-center gap-1 rounded-lg border border-[#6d3c4b] bg-[#121e34] px-3 py-1.5 text-[11px] font-semibold text-[#ffc2c8] hover:bg-[#3a2430]"
                      >
                        <X className="h-3.5 w-3.5" />
                        Reject
                      </button>
                    </div>
                  ) : (
                    <p className="mt-2.5 text-[11px] text-[#9bacbf]">
                      Decision stored in local demo state only. No enterprise action was executed.
                    </p>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
