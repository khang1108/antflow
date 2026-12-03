import { RepositoryActions } from '@/features/repositories/components/RepositoryActions';
import { RepositorySummary } from '@/features/repositories/components/RepositorySummary';
import {
  type FleetDepartment
} from '@/shared/api/fleetCoordinationApi';
import {
  type AuditScheduleMode,
  type RegisteredTargetDto
} from '@/shared/api/securityApi';
import type { AppRoute, CampaignNavIntent, KnowledgeGraphNavIntent } from '@/store/useAppStore';
import type { Dispatch, SetStateAction } from 'react';

interface RepositoryCardsProps {
  filteredTargets: RegisteredTargetDto[];
  departmentByTargetId: Map<string, FleetDepartment>;
  schedules: Record<string, AuditScheduleMode>;
  resyncingId: string | null;
  openRepository: (intent: { targetId: string; }) => void;
  isOrgAdmin: boolean;
  savingScheduleId: string | null;
  handleScheduleChange: (targetId: string, nextMode: AuditScheduleMode) => Promise<void>;
  openKnowledgeGraph: (intent: KnowledgeGraphNavIntent) => void;
  openCampaign: (intent: CampaignNavIntent) => void;
  setRoute: (route: AppRoute) => void;
  handleResync: (target: RegisteredTargetDto) => Promise<void>;
  setRemoveTarget: Dispatch<SetStateAction<RegisteredTargetDto | null>>;
}

export function RepositoryCards({
  filteredTargets,
  departmentByTargetId,
  schedules,
  resyncingId,
  openRepository,
  isOrgAdmin,
  savingScheduleId,
  handleScheduleChange,
  openKnowledgeGraph,
  openCampaign,
  setRoute,
  handleResync,
  setRemoveTarget,
}: RepositoryCardsProps) {
  return (
    <>
      {filteredTargets.map((target) => {
        const dept = departmentByTargetId.get(target.targetId);
        const schedule = schedules[target.targetId] ?? 'off';
        const stats = target.graphStats;
        const resyncing = resyncingId === target.targetId;

        return (
          <article
            key={target.targetId}
            data-testid={`repo-card-${target.targetId}`}
            className="af-island af-island-hover p-5"
          >
            <div className="flex flex-col gap-3">
              <RepositorySummary
                openRepository={openRepository}
                target={target}
                dept={dept}
                stats={stats}
              />

              <RepositoryActions
                target={target}
                schedule={schedule}
                isOrgAdmin={isOrgAdmin}
                savingScheduleId={savingScheduleId}
                handleScheduleChange={handleScheduleChange}
                openKnowledgeGraph={openKnowledgeGraph}
                openCampaign={openCampaign}
                setRoute={setRoute}
                resyncing={resyncing}
                handleResync={handleResync}
                setRemoveTarget={setRemoveTarget}
              />
            </div>
          </article>
        );
      })}
    </>
  );
}
