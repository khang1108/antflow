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
            { value: 'off', label: 'Off' },
            { value: 'nightly_diff', label: 'Nightly' },
            { value: 'weekly_full', label: 'Weekly' },
          ]}
        />
      </label>

      <Button
        variant="secondary"
        size="xs"
        className="border-sky-400/25 bg-sky-400/10 text-sky-200 hover:border-sky-400/40 hover:bg-sky-400/15 hover:text-sky-100"
        onClick={() =>
          openKnowledgeGraph({
            level: 'service',
            targetId: target.targetId,
          })
        }
      >
        View Graph
      </Button>

      <Button variant="secondary" size="xs" className="border-emerald-400/25 bg-emerald-400/10 text-emerald-200 hover:border-emerald-400/40 hover:bg-emerald-400/15 hover:text-emerald-100" onClick={() => openCampaign({ targetId: target.targetId })}>
        Campaigns
      </Button>

      <Button
        variant="secondary"
        size="xs"
        onClick={() => flyToOfficeDepartment(target.targetId, setRoute)}
      >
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
        Configure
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
        {resyncing ? 'Syncing…' : 'Sync'}
      </Button>

      <Button
        variant="danger"
        size="xs"
        disabled={!isOrgAdmin}
        title={isOrgAdmin ? 'Deboard and remove repository' : 'org_admin required'}
        onClick={() => setRemoveTarget(target)}
      >
        Remove
      </Button>
    </div>
  );
}
