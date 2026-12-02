import { Button } from '@/shared/ui/Button';
import { SegmentedMeter } from '@/shared/ui/SegmentedMeter';
import { StatusPill } from '@/shared/ui/StatusPill';
import type { ContainmentAction } from '@contracts/index';
import { Check, X } from 'lucide-react';

interface ContainmentRequestsProps {
  containmentRequests: {
    id: string;
    orgId: string;
    incidentId: string;
    targetId: string;
    kind: "block_signature";
    status: "pending_approval" | "active" | "lifted" | "expired";
    rule: {
      id: string;
      kind: "block_signature";
      method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS" | null;
      path: string;
      matchers: { location: "path" | "body" | "query" | "header"; pattern: string; }[];
      description: string;
    };
    policyId: string | null;
    approvalRequestId: string | null;
    activatedAt: string | null;
    expiresAt: string;
    liftedAt: string | null;
    liftedBy: string | null;
    liftReason: string | null;
    deployment: {
      environment: string;
      revision: string;
      evidence: string;
      note: string;
      confirmedBy: string;
      confirmedAt: string;
    } | null;
    history: {
      kind: "lifted" | "expired" | "activated" | "rejected" | "renewed" | "deployment_confirmed";
      at: string;
      actorId: string;
      note: string;
    }[];
    review: {
      falsePositiveRate: number;
      sampledLegitRequests: number;
      matchedLegitRequests: number;
      rationale: string | null;
      reviewedBy: string | null;
      reviewedAt: string;
    } | null;
    createdAt: string;
  }[];
  securityBusyIds: Record<string, boolean>;
  handleContainmentDecision: (action: ContainmentAction, decision: "approved" | "rejected") => Promise<void>;
}

export function ContainmentRequests({ containmentRequests, securityBusyIds, handleContainmentDecision }: ContainmentRequestsProps) {
  return (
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
  );
}
