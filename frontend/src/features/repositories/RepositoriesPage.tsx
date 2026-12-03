import { RepositoryCards } from '@/features/repositories/components/RepositoryCards';
import { RepositoryKpis } from '@/features/repositories/components/RepositoryKpis';
import { useEnvironmentSetupPolling } from '@/features/repositories/hooks/useEnvironmentSetupPolling';
import { useRepositoryActions } from '@/features/repositories/hooks/useRepositoryActions';
import { useRepositoryProjection } from '@/features/repositories/hooks/useRepositoryProjection';
import { useRepositorySnapshot } from '@/features/repositories/hooks/useRepositorySnapshot';
import {
  type FleetDepartment
} from '@/shared/api/fleetCoordinationApi';
import {
  type AuditScheduleMode,
  type RegisteredTargetDto
} from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { PageHeader } from '@/shared/ui/PageHeader';
import { useAppStore } from '@/store/useAppStore';
import {
  FolderGit2,
  Plus,
  RefreshCw,
  Search
} from 'lucide-react';
import { useState } from 'react';
import { RemoveRepositoryModal } from './RemoveRepositoryModal';
import {
  openRepoOnboardingModal
} from './repositories.utils';
import { SystemsPanel } from './SystemsPanel';
import { useSystems } from './useSystems';

export function RepositoriesPage() {
  const authSession = useAppStore((s) => s.authSession);
  const setRoute = useAppStore((s) => s.setRoute);
  const openCampaign = useAppStore((s) => s.openCampaign);
  const openRepository = useAppStore((s) => s.openRepository);
  const openKnowledgeGraph = useAppStore((s) => s.openKnowledgeGraph);
  const setSecurityTargets = useAppStore((s) => s.setSecurityTargets);
  const showToast = useAppStore((s) => s.showToast);

  const isOrgAdmin = (authSession?.principal.roles ?? []).includes('org_admin');
  const systems = useSystems();

  const [targets, setTargets] = useState<RegisteredTargetDto[]>([]);
  const [fleetCrossLinksCount, setFleetCrossLinksCount] = useState<number | null>(null);
  const [departments, setDepartments] = useState<FleetDepartment[]>([]);
  const [schedules, setSchedules] = useState<Record<string, AuditScheduleMode>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  const [resyncingId, setResyncingId] = useState<string | null>(null);
  const [savingScheduleId, setSavingScheduleId] = useState<string | null>(null);
  const [removeTarget, setRemoveTarget] = useState<RegisteredTargetDto | null>(null);

  const { refreshData } = useRepositorySnapshot({
    setRefreshing,
    setError,
    setTargets,
    setFleetCrossLinksCount,
    setSecurityTargets,
    setDepartments,
    setSchedules,
    setLoading,
  });
  useEnvironmentSetupPolling({ targets, refreshData });

  const { departmentByTargetId, filteredTargets, kpi } = useRepositoryProjection({
    departments,
    searchQuery,
    targets,
    fleetCrossLinksCount,
  });

  const { handleResync, handleScheduleChange } = useRepositoryActions({
    setResyncingId,
    setError,
    setTargets,
    showToast,
    schedules,
    setSavingScheduleId,
    setSchedules,
  });
  return (
    <div className="space-y-5">
      <PageHeader
        title="Repositories & Service Pods"
        subtitle="Manage onboarded Git repositories, CI/CD build & run YAML, vaulted sandbox .env variables, Shield Gateway routes, and 3D service pods."
        actions={
          <>
            <Button
              variant="secondary"
              disabled={refreshing || loading}
              onClick={() => void refreshData()}
            >
              <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </Button>
            <Button
              variant="primary"
              disabled={!isOrgAdmin}
              title={isOrgAdmin ? 'Onboard a repository' : 'org_admin required'}
              onClick={openRepoOnboardingModal}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Repository
            </Button>
          </>
        }
      />

      {error && <InlineAlert tone="danger">{error}</InlineAlert>}

      {/* Unified Dashed-Divider KPI Island */}
      <RepositoryKpis
        kpi={kpi}
      />

      {loading ? (
        <div className="af-island px-6 py-14 text-center text-xs text-zinc-400">
          Loading repositories and 3D service pod topology…
        </div>
      ) : targets.length === 0 ? (
        <EmptyState
          icon={<FolderGit2 className="h-6 w-6" />}
          title="No repositories onboarded yet"
          description="Clone a Git HTTPS repository with a CI/CD build & run YAML and vaulted .env variables to stitch the Knowledge Graph and provision a 3D service pod."
          action={
            <Button
              variant="primary"
              disabled={!isOrgAdmin}
              title={isOrgAdmin ? 'Onboard a repository' : 'org_admin required'}
              onClick={openRepoOnboardingModal}
            >
              <Plus className="h-3.5 w-3.5" />
              Add Repository
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="af-island flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div className="relative min-w-[240px] max-w-md flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter repositories by name, targetId, stack, or source…"
                className="af-capsule-input w-full pl-9"
              />
            </div>
            <span className="rounded-full border border-[var(--border-input)] bg-[#18181f] px-3 py-1 font-mono text-[0.72rem] text-zinc-400 tabular-nums">
              {filteredTargets.length} of {targets.length} shown
            </span>
          </div>

          {filteredTargets.length === 0 ? (
            <div className="af-subcard border-dashed px-6 py-10 text-center text-xs text-zinc-400">
              No repositories match &ldquo;{searchQuery}&rdquo;.
            </div>
          ) : (
            <div className="grid gap-4">
              <RepositoryCards
                filteredTargets={filteredTargets}
                departmentByTargetId={departmentByTargetId}
                schedules={schedules}
                resyncingId={resyncingId}
                openRepository={openRepository}
                isOrgAdmin={isOrgAdmin}
                savingScheduleId={savingScheduleId}
                handleScheduleChange={handleScheduleChange}
                openKnowledgeGraph={openKnowledgeGraph}
                openCampaign={openCampaign}
                setRoute={setRoute}
                handleResync={handleResync}
                setRemoveTarget={setRemoveTarget}
              />
            </div>
          )}
        </div>
      )}

      <SystemsPanel data={systems.data} reload={systems.reload} isOrgAdmin={isOrgAdmin} />

      <RemoveRepositoryModal
        open={removeTarget !== null}
        target={removeTarget}
        onClose={() => setRemoveTarget(null)}
        onDeleted={(deletedId) => {
          setTargets((prev) => prev.filter((t) => t.targetId !== deletedId));
        }}
      />
    </div>
  );
}
