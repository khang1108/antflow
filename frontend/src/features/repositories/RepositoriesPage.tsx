import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  FolderGit2,
  GitBranch,
  KeyRound,
  Network,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import {
  fleetCoordinationApi,
  type FleetDepartment,
} from '@/shared/api/fleetCoordinationApi';
import {
  securityApi,
  type AuditScheduleMode,
  type RegisteredTargetDto,
} from '@/shared/api/securityApi';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { InlineAlert } from '@/shared/ui/InlineAlert';
import { PageHeader } from '@/shared/ui/PageHeader';
import { StatusPill } from '@/shared/ui/StatusPill';
import { useWorkforceStore } from '@/store/useWorkforceStore';
import { RemoveRepositoryModal } from './RemoveRepositoryModal';
import {
  TARGETS_UPDATED_EVENT,
  dispatchTargetsUpdated,
  flyToOfficeDepartment,
  formatEcosystemLabel,
  formatLanguageLabel,
  formatTargetSourceLabel,
  openRepoConfigModal,
  openRepoOnboardingModal,
} from './repositories.utils';

export function RepositoriesPage() {
  const authSession = useWorkforceStore((s) => s.authSession);
  const setRoute = useWorkforceStore((s) => s.setRoute);
  const openKnowledgeGraph = useWorkforceStore((s) => s.openKnowledgeGraph);
  const setSecurityTargets = useWorkforceStore((s) => s.setSecurityTargets);
  const showToast = useWorkforceStore((s) => s.showToast);

  const isOrgAdmin = (authSession?.principal.roles ?? []).includes('org_admin');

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

  const fetchRepositorySnapshot = useCallback(async () => {
    const [targetsRes, deptRes] = await Promise.all([
      securityApi.listTargets(),
      fleetCoordinationApi
        .listDepartments()
        .catch(() => ({ departments: [] as FleetDepartment[] })),
    ]);

    const scheduleEntries = await Promise.all(
      targetsRes.targets.map(async (t) => {
        try {
          const res = await securityApi.getTargetAuditSchedule(t.targetId);
          return [t.targetId, res.auditSchedule] as const;
        } catch {
          return [t.targetId, 'off' as const] as const;
        }
      }),
    );

    return {
      targets: targetsRes.targets,
      fleetCrossServiceLinksCount: targetsRes.fleetCrossServiceLinksCount ?? null,
      skillPacks: targetsRes.skillPacks,
      departments: deptRes.departments,
      schedules: Object.fromEntries(scheduleEntries) as Record<string, AuditScheduleMode>,
    };
  }, []);

  const refreshData = useCallback(async () => {
    setRefreshing(true);
    setError(null);
    try {
      const snapshot = await fetchRepositorySnapshot();
      setTargets(snapshot.targets);
      setFleetCrossLinksCount(snapshot.fleetCrossServiceLinksCount);
      setSecurityTargets(snapshot.targets, snapshot.skillPacks);
      setDepartments(snapshot.departments);
      setSchedules(snapshot.schedules);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Failed to load registered repositories.',
      );
    } finally {
      setRefreshing(false);
    }
  }, [fetchRepositorySnapshot, setSecurityTargets]);

  useEffect(() => {
    let cancelled = false;
    void fetchRepositorySnapshot()
      .then((snapshot) => {
        if (cancelled) return;
        setTargets(snapshot.targets);
        setFleetCrossLinksCount(snapshot.fleetCrossServiceLinksCount);
        setSecurityTargets(snapshot.targets, snapshot.skillPacks);
        setDepartments(snapshot.departments);
        setSchedules(snapshot.schedules);
        setError(null);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(
            err instanceof Error ? err.message : 'Failed to load registered repositories.',
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [fetchRepositorySnapshot, setSecurityTargets]);

  useEffect(() => {
    const onTargetsUpdated = () => {
      void refreshData();
    };
    window.addEventListener(TARGETS_UPDATED_EVENT, onTargetsUpdated);
    return () => {
      window.removeEventListener(TARGETS_UPDATED_EVENT, onTargetsUpdated);
    };
  }, [refreshData]);

  const departmentByTargetId = useMemo(() => {
    const map = new Map<string, FleetDepartment>();
    for (const dept of departments) {
      if (dept.kind === 'repo_department' && dept.targetId) {
        map.set(dept.targetId, dept);
      }
    }
    return map;
  }, [departments]);

  const filteredTargets = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return targets;
    return targets.filter(
      (t) =>
        t.displayName.toLowerCase().includes(q) ||
        t.targetId.toLowerCase().includes(q) ||
        t.repoRef.toLowerCase().includes(q) ||
        t.language.toLowerCase().includes(q) ||
        (t.ecosystems ?? []).some((eco) => eco.toLowerCase().includes(q)) ||
        (t.source ?? '').toLowerCase().includes(q),
    );
  }, [targets, searchQuery]);

  const kpi = useMemo(() => {
    const repoDepts = departments.filter((d) => d.kind === 'repo_department');
    const deptCount = repoDepts.length > 0 ? repoDepts.length : targets.length;
    const workerCount =
      repoDepts.length > 0
        ? repoDepts.reduce((sum, d) => sum + d.workers.length, 0)
        : targets.length * 8;

    let entrypoints = 0;
    let sinks = 0;
    let perTargetCrossSum = 0;
    for (const t of targets) {
      entrypoints += t.graphStats?.entrypoints ?? 0;
      sinks += t.graphStats?.sinks ?? 0;
      perTargetCrossSum += t.graphStats?.crossServiceLinksCount ?? 0;
    }
    const crossLinks =
      fleetCrossLinksCount !== null
        ? fleetCrossLinksCount
        : Math.floor(perTargetCrossSum / 2);

    return {
      repoCount: targets.length,
      deptCount,
      workerCount,
      entrypoints,
      sinks,
      crossLinks,
    };
  }, [departments, targets, fleetCrossLinksCount]);

  async function handleResync(target: RegisteredTargetDto) {
    setResyncingId(target.targetId);
    setError(null);
    try {
      const res = await securityApi.resyncTarget(
        target.targetId,
        target.source === 'git_clone' ? { pullRemote: true } : undefined,
      );
      setTargets((prev) =>
        prev.map((item) => (item.targetId === res.target.targetId ? res.target : item)),
      );
      dispatchTargetsUpdated('resynced', res.target.targetId);
      const statsMsg = res.onboarding
        ? ` · ${res.onboarding.graphStats.entrypoints} entrypoints, ${res.onboarding.graphStats.sinks} sinks`
        : '';
      showToast(`Re-synced "${res.target.displayName}"${statsMsg}`);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : `Failed to resync '${target.targetId}'.`,
      );
    } finally {
      setResyncingId(null);
    }
  }

  async function handleScheduleChange(targetId: string, nextMode: AuditScheduleMode) {
    const prevMode = schedules[targetId] ?? 'off';
    setSavingScheduleId(targetId);
    setSchedules((prev) => ({ ...prev, [targetId]: nextMode }));
    try {
      const updated = await securityApi.updateTargetAuditSchedule(targetId, nextMode);
      setSchedules((prev) => ({ ...prev, [targetId]: updated.auditSchedule }));
      showToast(`Audit schedule for ${targetId} set to ${updated.auditSchedule}.`);
    } catch (err) {
      setSchedules((prev) => ({ ...prev, [targetId]: prevMode }));
      setError(
        err instanceof Error ? err.message : `Failed to update schedule for '${targetId}'.`,
      );
    } finally {
      setSavingScheduleId(null);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Repositories & Departments"
        subtitle="Manage onboarded Git repositories, CI/CD build & run YAML, vaulted sandbox .env variables, Shield Gateway routes, and 3D departments."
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

      {/* KPI Strip */}
      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
          <div className="text-[0.6875rem] font-medium tracking-wider text-zinc-500 uppercase">
            Registered Repos
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight text-zinc-100 tabular-nums">
            {kpi.repoCount}
          </div>
          <div className="mt-1 text-[0.75rem] text-zinc-500">
            Active CI/CD pipeline targets
          </div>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
          <div className="text-[0.6875rem] font-medium tracking-wider text-zinc-500 uppercase">
            3D Departments &amp; Workforce
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight text-zinc-100 tabular-nums">
            {kpi.deptCount} <span className="text-sm font-normal text-zinc-500">·</span>{' '}
            {kpi.workerCount}
          </div>
          <div className="mt-1 text-[0.75rem] text-zinc-500 tabular-nums">
            {kpi.deptCount} × 8 Chibi digital workers
          </div>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
          <div className="text-[0.6875rem] font-medium tracking-wider text-zinc-500 uppercase">
            Graphify Entrypoints &amp; Sinks
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight text-zinc-100 tabular-nums">
            {kpi.entrypoints} <span className="text-sm font-normal text-zinc-500">/</span>{' '}
            {kpi.sinks}
          </div>
          <div className="mt-1 text-[0.75rem] text-zinc-500">
            AST routes &amp; sensitive sinks
          </div>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-[#111114] p-4">
          <div className="text-[0.6875rem] font-medium tracking-wider text-zinc-500 uppercase">
            Cross-Service Channels
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight text-zinc-100 tabular-nums">
            {kpi.crossLinks}
          </div>
          <div className="mt-1 text-[0.75rem] text-zinc-500">
            HTTP, Kafka, MQ, gRPC links
          </div>
        </div>
      </section>

      {loading ? (
        <div className="rounded-lg border border-zinc-800 bg-[#111114] px-6 py-14 text-center text-xs text-zinc-500">
          Loading repositories and 3D department topology…
        </div>
      ) : targets.length === 0 ? (
        <EmptyState
          icon={<FolderGit2 className="h-6 w-6" />}
          title="No repositories onboarded yet"
          description="Clone a Git HTTPS repository with a CI/CD build & run YAML and vaulted .env variables to stitch the Knowledge Graph and provision an 8-worker 3D department."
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
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative min-w-[240px] flex-1 max-w-md">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter repositories by name, targetId, language, or source…"
                className="h-8 w-full rounded-md border border-zinc-800 bg-[#111114] pr-3 pl-8 text-xs text-zinc-100 placeholder:text-zinc-600 outline-none focus:border-zinc-600"
              />
            </div>
            <span className="font-mono text-[0.75rem] text-zinc-500 tabular-nums">
              {filteredTargets.length} of {targets.length} shown
            </span>
          </div>

          {filteredTargets.length === 0 ? (
            <div className="rounded-lg border border-dashed border-zinc-800 bg-[#111114]/60 px-6 py-10 text-center text-xs text-zinc-500">
              No repositories match &ldquo;{searchQuery}&rdquo;.
            </div>
          ) : (
            <div className="grid gap-3">
              {filteredTargets.map((target) => {
                const dept = departmentByTargetId.get(target.targetId);
                const schedule = schedules[target.targetId] ?? 'off';
                const stats = target.graphStats;
                const resyncing = resyncingId === target.targetId;

                return (
                  <article
                    key={target.targetId}
                    data-testid={`repo-card-${target.targetId}`}
                    className="rounded-lg border border-zinc-800 bg-[#111114] p-4 transition-colors hover:border-zinc-700"
                  >
                    <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
                      <div className="min-w-0 flex-1 space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-sm font-semibold tracking-tight text-zinc-100">
                            {target.displayName}
                          </h2>
                          <span className="rounded border border-zinc-800 bg-[#09090b] px-2 py-0.5 font-mono text-[0.6875rem] text-zinc-300">
                            {target.targetId}
                          </span>
                          <span className="rounded border border-zinc-800 bg-[#09090b] px-2 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
                            {formatTargetSourceLabel(target.source)}
                          </span>
                          {(target.ecosystems && target.ecosystems.length > 0
                            ? target.ecosystems
                            : null
                          )?.map((eco) => (
                            <span
                              key={eco}
                              className="rounded border border-zinc-800 bg-[#09090b] px-2 py-0.5 font-mono text-[0.6875rem] text-zinc-400"
                            >
                              {formatEcosystemLabel(eco)}
                            </span>
                          )) ?? (
                            <span className="rounded border border-zinc-800 bg-[#09090b] px-2 py-0.5 font-mono text-[0.6875rem] text-zinc-400">
                              {formatLanguageLabel(target.language)}
                            </span>
                          )}
                          {target.hasEnvVars && (
                            <span className="inline-flex items-center gap-1 rounded border border-zinc-800 bg-[#09090b] px-2 py-0.5 font-mono text-[0.6875rem] text-zinc-300">
                              <KeyRound className="h-3 w-3 text-zinc-400" />
                              {target.envKeys?.length ?? 0} env
                            </span>
                          )}
                          {target.gatewayUpstreamUrl && (
                            <span
                              title={target.gatewayUpstreamUrl}
                              className="inline-flex items-center gap-1 rounded border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[0.6875rem] text-emerald-300"
                            >
                              <ShieldCheck className="h-3 w-3" />
                              Shield Gateway
                            </span>
                          )}
                          {dept && <StatusPill status={dept.status} />}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[0.75rem] text-zinc-500">
                          <span className="truncate">{target.repoRef}</span>
                          <span className="inline-flex items-center gap-1 text-zinc-400">
                            <GitBranch className="h-3 w-3" />
                            {target.baseBranch}
                          </span>
                          {target.githubRepo && (
                            <span className="text-zinc-400">GitHub: {target.githubRepo}</span>
                          )}
                          <span className="text-zinc-400">
                            Dept: {dept?.id ?? `dept:${target.targetId}`} (
                            {dept?.workers.length ?? 8} workers)
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1 font-mono text-[0.75rem] tabular-nums">
                          {stats ? (
                            <>
                              <span className="rounded border border-zinc-800/80 bg-[#09090b] px-2 py-0.5 text-zinc-300">
                                {stats.files} files
                              </span>
                              <span className="rounded border border-zinc-800/80 bg-[#09090b] px-2 py-0.5 text-zinc-300">
                                {stats.symbols} symbols
                              </span>
                              <span className="rounded border border-zinc-800/80 bg-[#09090b] px-2 py-0.5 text-zinc-300">
                                {stats.entrypoints} entrypoints
                              </span>
                              <span className="rounded border border-zinc-800/80 bg-[#09090b] px-2 py-0.5 text-zinc-300">
                                {stats.sinks} sinks
                              </span>
                              <span className="rounded border border-zinc-800/80 bg-[#09090b] px-2 py-0.5 text-zinc-300">
                                {stats.attackPaths} attack paths
                              </span>
                              <span className="rounded border border-zinc-800/80 bg-[#09090b] px-2 py-0.5 text-zinc-300">
                                {stats.crossServiceLinksCount} cross-links
                              </span>
                            </>
                          ) : (
                            <span className="text-zinc-500">
                              Graphify metrics populate after sync
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex shrink-0 flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1.5 text-[0.75rem] text-zinc-400">
                          <span>Schedule</span>
                          <select
                            aria-label={`Audit schedule for ${target.targetId}`}
                            value={schedule}
                            disabled={!isOrgAdmin || savingScheduleId === target.targetId}
                            title={
                              isOrgAdmin
                                ? 'Scheduled security audit cadence'
                                : 'org_admin required'
                            }
                            onChange={(e) =>
                              void handleScheduleChange(
                                target.targetId,
                                e.target.value as AuditScheduleMode,
                              )
                            }
                            className="h-7 rounded-md border border-zinc-800 bg-[#09090b] px-2 font-mono text-[0.75rem] text-zinc-200 outline-none focus:border-zinc-600 disabled:opacity-55"
                          >
                            <option value="off">off</option>
                            <option value="nightly_diff">nightly_diff</option>
                            <option value="weekly_full">weekly_full</option>
                          </select>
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

                        <Button
                          variant="secondary"
                          size="xs"
                          onClick={() => flyToOfficeDepartment(target.targetId, setRoute)}
                        >
                          <Building2 className="h-3 w-3" />
                          3D Room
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
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}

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
