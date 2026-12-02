import {
  parseSecurityApprovalResource,
  type SecurityApproval
} from '@/shared/api/policiesApi';
import { Button } from '@/shared/ui/Button';
import { StatusPill } from '@/shared/ui/StatusPill';
import { Check, X } from 'lucide-react';

interface SecurityPrRequestsProps {
  securityApprovals: {
    id: string;
    orgId: string;
    incidentId: string | null;
    requestedBy: string;
    actionFingerprint: string;
    subject: string;
    resource: string;
    scope: string;
    policyVersion: string;
    status: "pending" | "consumed" | "rejected" | "expired";
    decisionByPrincipalId: string | null;
    decisionReason: string | null;
    expiresAt: string;
    decidedAt: string | null;
    consumedAt: string | null;
    createdAt: string;
  }[];
  securityBusyIds: Record<string, boolean>;
  describeApprovalResource: (approval: SecurityApproval) => string;
  handleSecurityDecision: (approval: SecurityApproval, decision: "approved" | "rejected") => Promise<void>;
}

export function SecurityPrRequests({ securityApprovals, securityBusyIds, describeApprovalResource, handleSecurityDecision }: SecurityPrRequestsProps) {
  return (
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
  );
}
