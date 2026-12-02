import type { Organization } from '@/domain/entities/audit';
import { type AppRoute } from '@/store/useAppStore';
import { useEffect, useRef, useState } from 'react';
import { APPROVALS_POLL_INTERVAL_MS, fetchPendingApprovalsCount } from './shellHelpers';

export function usePendingApprovals(route: AppRoute, organization: Organization) {
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);
  const approvalsReqSeqRef = useRef(0);
  const prevRouteRef = useRef(route);

  useEffect(() => {
    let cancelled = false;

    async function pollApprovals() {
      const reqId = ++approvalsReqSeqRef.current;
      try {
        const count = await fetchPendingApprovalsCount();
        if (!cancelled && reqId === approvalsReqSeqRef.current) {
          setPendingApprovalsCount(count);
        }
      } catch {
        // Ignore when offline or unauthenticated
      }
    }

    void pollApprovals();
    const timer = window.setInterval(() => {
      void pollApprovals();
    }, APPROVALS_POLL_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [organization.id]);

  useEffect(() => {
    const prevRoute = prevRouteRef.current;
    prevRouteRef.current = route;
    if (prevRoute === route || (route !== 'approvals' && prevRoute !== 'approvals')) {
      return;
    }

    let cancelled = false;
    const reqId = ++approvalsReqSeqRef.current;
    void fetchPendingApprovalsCount()
      .then((count) => {
        if (!cancelled && reqId === approvalsReqSeqRef.current) {
          setPendingApprovalsCount(count);
        }
      })
      .catch(() => undefined);

    return () => {
      cancelled = true;
    };
  }, [route]);
  return { pendingApprovalsCount };
}
