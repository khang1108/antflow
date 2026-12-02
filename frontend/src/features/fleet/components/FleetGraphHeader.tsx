import { type InspectorSelection } from '@/features/fleet/components/GraphInspectorRail';
import {
  openRepoOnboardingModal
} from '@/features/repositories/repositories.utils';
import { Button } from '@/shared/ui/Button';
import { PageHeader } from '@/shared/ui/PageHeader';
import type { AppRoute } from '@/store/useAppStore';
import {
  ArrowLeft,
  FolderGit2,
  Plus,
  RefreshCw
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface FleetGraphHeaderProps {
  level: "fleet" | "service";
  selectedTargetId: string | null;
  setLevel: Dispatch<SetStateAction<"fleet" | "service">>;
  setSelection: Dispatch<SetStateAction<InspectorSelection | null>>;
  setRoute: (route: AppRoute) => void;
  refreshing: boolean;
  fleetLoading: boolean;
  l2Loading: boolean;
  handleRefresh: () => Promise<void>;
  isOrgAdmin: boolean;
}

export function FleetGraphHeader({
  level,
  selectedTargetId,
  setLevel,
  setSelection,
  setRoute,
  refreshing,
  fleetLoading,
  l2Loading,
  handleRefresh,
  isOrgAdmin,
}: FleetGraphHeaderProps) {
  return (
    <PageHeader
      title={
        level === 'service' && selectedTargetId
          ? `Security Knowledge Graph · ${selectedTargetId}`
          : 'Fleet Knowledge Graph'
      }
      subtitle={
        level === 'service'
          ? 'Intra-service attack surface, dependency reachability, shared-state races, and blast radius (0 LLM tokens).'
          : 'Service connections, CVE reachability, and response planning.'
      }
      actions={
        <div className="flex flex-wrap items-center gap-2">
          {level === 'service' && (
            <Button
              variant="secondary"
              data-testid="back-to-fleet-btn"
              onClick={() => {
                setLevel('fleet');
                setSelection(null);
              }}
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Fleet
            </Button>
          )}
          <Button
            variant="secondary"
            onClick={() => setRoute('repositories')}
          >
            <FolderGit2 className="h-3.5 w-3.5" />
            Repositories
          </Button>
          <Button
            variant="secondary"
            disabled={refreshing || fleetLoading || l2Loading}
            onClick={() => void handleRefresh()}
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Scanning…' : level === 'service' ? 'Rescan Service' : 'Rescan Fleet'}
          </Button>
          <Button
            variant="primary"
            disabled={!isOrgAdmin}
            title={isOrgAdmin ? 'Onboard a repository' : 'org_admin required'}
            onClick={openRepoOnboardingModal}
          >
            <Plus className="h-3.5 w-3.5" />
            Add Repo
          </Button>
        </div>
      }
    />
  );
}
