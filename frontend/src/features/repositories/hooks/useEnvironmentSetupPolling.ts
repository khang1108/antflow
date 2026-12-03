import type { EnvironmentProposalStateDto } from '@/shared/api/security/environmentTypes';
import { useEffect } from 'react';

interface UseEnvironmentSetupPollingProps {
  targets: ReadonlyArray<{ environmentProposal?: EnvironmentProposalStateDto | null }>;
  refreshData: () => Promise<void>;
}

export function useEnvironmentSetupPolling({
  targets,
  refreshData,
}: UseEnvironmentSetupPollingProps): void {
  const hasRunningSetup = targets.some(
    (target) => target.environmentProposal?.status === 'running',
  );

  useEffect(() => {
    if (!hasRunningSetup) return;
    const timer = setInterval(() => {
      void refreshData();
    }, 4000);
    return () => {
      clearInterval(timer);
    };
  }, [hasRunningSetup, refreshData]);
}
