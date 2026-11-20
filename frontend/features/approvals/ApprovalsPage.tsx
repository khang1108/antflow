import { Check, ShieldCheck, X } from 'lucide-react';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { Avatar } from '@/shared/ui/Avatar';
import { EmptyState } from '@/shared/ui/EmptyState';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusPill } from '@/shared/ui/StatusPill';

export function ApprovalsPage() {
  const approvals = useWorkforceStore((s) => s.approvals);
  const workers = useWorkforceStore((s) => s.workers);
  const decideApproval = useWorkforceStore((s) => s.decideApproval);

  return (
    <div>
      <PageHeader
        title="Approval inbox"
        subtitle="Explicit human decisions for requests outside the delegated authority boundary."
      />

      {approvals.length === 0 ? (
        <EmptyState
          icon={<ShieldCheck className="h-5 w-5" />}
          title="No pending approvals"
          description="Requests requiring human authorization will appear here."
        />
      ) : (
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
                  <h3 className="text-sm font-semibold text-[#edf3ff]">{approval.title}</h3>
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
      )}

      <p className="mt-4 text-[11px] leading-relaxed text-[#9bacbf]">
        In production (Milestone 4), approvals are immutable, single-use, time-bounded, bound
        to action hash <code className="font-mono">requestedActionHash</code> and enforced at the
        backend execution boundary.
      </p>
    </div>
  );
}
