import {
  flyToOfficeDepartment,
  openRepoConfigModal
} from '@/features/repositories/repositories.utils';
import {
  type AuditScheduleMode,
  type RegisteredTargetDto
} from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import { Select } from '@/shared/ui/Select';
import type { AppRoute, CampaignNavIntent, KnowledgeGraphNavIntent } from '@/store/useAppStore';
import {
  Building2,
  Network,
  RefreshCw,
  ScanSearch,
  SlidersHorizontal,
  Trash2
} from 'lucide-react';
import type { Dispatch, SetStateAction } from 'react';

interface RepositoryActionsProps {
  target: RegisteredTargetDto;
  schedule: AuditScheduleMode;
  isOrgAdmin: boolean;
  savingScheduleId: string | null;
  handleScheduleChange: (targetId: string, nextMode: AuditScheduleMode) => Promise<void>;
  openKnowledgeGraph: (intent: KnowledgeGraphNavIntent) => void;
  openCampaign: (intent: CampaignNavIntent) => void;
  setRoute: (route: AppRoute) => void;
  resyncing: boolean;
  handleResync: (target: RegisteredTargetDto) => Promise<void>;
  setRemoveTarget: Dispatch<SetStateAction<RegisteredTargetDto | null>>;
}

export function RepositoryActions({
  target,
  schedule,
  isOrgAdmin,
  savingScheduleId,
  handleScheduleChange,
  openKnowledgeGraph,
  openCampaign,
  setRoute,
  resyncing,
  handleResync,
  setRemoveTarget,
}: RepositoryActionsProps) {
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-dashed border-[var(--border-subtle-strong)] pt-3">
      <label className="flex items-center gap-1.5 text-[0.75rem] text-zinc-400">
        <span>Schedule</span>
        <Select
          ariaLabel={`Audit schedule for ${target.targetId}`}
          value={schedule}
          disabled={!isOrgAdmin || savingScheduleId === target.targetId}
          title={
            isOrgAdmin
              ? 'Scheduled security audit cadence'
              : 'org_admin required'
          }
          onChange={(val) =>
            void handleScheduleChange(
              target.targetId,
              val as AuditScheduleMode,
            )
          }
          className="h-7.5 font-mono text-[0.75rem]"
          options={[
            { value: 'off', label: 'off' },
            { value: 'nightly_diff', label: 'nightly_diff' },
            { value: 'weekly_full', label: 'weekly_full' },
          ]}
        />
      </label>

      <Button
        variant="secondary"
        size="xs"
        onClick={() =>
          openKnowledgeGraph({
            level: 'service',
            targetId: target.targetId,
          })
        }
      >
        <Network className="h-3 w-3" />
        Knowledge Graph
      </Button>

      <Button variant="secondary" size="xs" onClick={() => openCampaign({ targetId: target.targetId })}>
        <ScanSearch className="h-3 w-3" />
        Campaigns
      </Button>

      <Button
        variant="secondary"
        size="xs"
        onClick={() => flyToOfficeDepartment(target.targetId, setRoute)}
      >
        <Building2 className="h-3 w-3" />
        3D Campus
      </Button>

      <Button
        variant="secondary"
        size="xs"
        disabled={!isOrgAdmin}
        title={
          isOrgAdmin
            ? 'Configure CI/CD pipeline YAML, Shield Gateway upstream, and vaulted .env'
            : 'org_admin required'
        }
        onClick={() => openRepoConfigModal(target.targetId)}
      >
        <SlidersHorizontal className="h-3 w-3" />
        Pipeline &amp; .env
      </Button>

      <Button
        variant="secondary"
        size="xs"
        disabled={!isOrgAdmin || resyncing}
        title={
          isOrgAdmin
            ? 'Pull latest remote commit and rebuild Security Graphify'
            : 'org_admin required'
        }
        onClick={() => void handleResync(target)}
      >
        <RefreshCw
          className={`h-3 w-3 ${resyncing ? 'animate-spin' : ''}`}
        />
        {resyncing ? 'Syncing…' : 'Sync & Re-Graphify'}
      </Button>

      <Button
        variant="danger"
        size="xs"
        disabled={!isOrgAdmin}
        title={isOrgAdmin ? 'Deboard and remove repository' : 'org_admin required'}
        onClick={() => setRemoveTarget(target)}
      >
        <Trash2 className="h-3 w-3" />
        Remove
      </Button>
    </div>
  );
}
