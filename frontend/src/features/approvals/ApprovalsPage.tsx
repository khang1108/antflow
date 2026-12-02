import {
  approvalsApi,
  parseSecurityApprovalResource,
  type SecurityApproval,
} from '@/shared/api/policiesApi';
import { shieldApi } from '@/shared/api/shieldApi';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { PageHeader } from '@/shared/ui/PageHeader';
import { useAppStore } from '@/store/useAppStore';
import type { ContainmentAction } from '@contracts/index';
import { RefreshCw, ShieldCheck } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ContainmentRequests } from "./inbox/ContainmentRequests";
import { SecurityPrRequests } from "./inbox/SecurityPrRequests";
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
        <ContainmentRequests
          containmentRequests={containmentRequests}
          securityBusyIds={securityBusyIds}
          handleContainmentDecision={handleContainmentDecision}
        />
      )}

      {/* Security PR Approval Requests */}
      {securityApprovals.length > 0 && (
        <SecurityPrRequests
          securityApprovals={securityApprovals}
          securityBusyIds={securityBusyIds}
          describeApprovalResource={describeApprovalResource}
          handleSecurityDecision={handleSecurityDecision}
        />
      )}
    </div>
  );
}
