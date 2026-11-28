import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import { STAGE_ROOM_ORDER } from '../model/tokens';
import type { OfficeWorker, StageRoomId, WorkerStatus } from '../model/types';
import { roleActivityKey, type WorkerIncidentActivity } from './incidentActivity';

export type DeploymentMode = 'hq' | 'field' | 'holo_relay';
export type ConduitTone = 'emerald' | 'amber' | 'rose' | 'sky' | 'idle';

export type TargetActivityByRole = Readonly<Record<string, WorkerIncidentActivity>>;
export type ActivitiesByTargetMap = Readonly<Record<string, TargetActivityByRole>>;

export interface ScopedWorkerEntry {
  scopedId: string;
  deptId: string;
  targetId?: string;
  baseWorkerId: string;
  isHoloRelay: boolean;
  deploymentMode: DeploymentMode;
  worker: OfficeWorker;
}

export interface CampusPodSummary {
  deptId: string;
  targetId?: string;
  solidCount: number;
  holoCount: number;
  totalCount: number;
  hasActiveConduit: boolean;
  conduitTone: ConduitTone;
  activeWorkerRoles: string[];
}

export interface CampusDeploymentPlan {
  entriesByDeptId: ReadonlyMap<string, ScopedWorkerEntry[]>;
  allEntries: ScopedWorkerEntry[];
  metaByScopedId: ReadonlyMap<string, ScopedWorkerEntry>;
  hqWorkerIds: ReadonlySet<string>;
  podSummaryByDeptId: ReadonlyMap<string, CampusPodSummary>;
}

export const FIELD_POD_STATION_BY_ROLE: Readonly<Record<string, string>> = {
  'Recon & Threat Modeler': 'pod-graphify',
  'Red Team Operator': 'pod-sandbox',
  'Blue Team Engineer': 'pod-worktree',
  'Containment Officer': 'pod-gateway',
  'Security Gatekeeper': 'pod-canary',
};

export const FALLBACK_DISPATCH_ROLES: ReadonlySet<string> = new Set([
  'Red Team Operator',
  'Blue Team Engineer',
  'Recon & Threat Modeler',
]);

const ACTIVE_POD_EXECUTION_STATUSES: ReadonlySet<WorkerStatus> = new Set([
  'working',
  'collaborating',
  'meeting',
  'error',
]);

const ACTIVE_HQ_TARGET_STATUSES: ReadonlySet<WorkerStatus> = new Set([
  'working',
  'collaborating',
  'meeting',
  'waiting',
  'error',
]);

const STATUS_PRIORITY: Readonly<Record<WorkerStatus, number>> = {
  error: 100,
  waiting: 90,
  working: 80,
  collaborating: 75,
  meeting: 70,
  completed: 50,
  idle: 10,
  offline: 5,
  unknown: 0,
};

const DEFAULT_HQ_DEPT_ID = 'dept:fleet-command';

export function isDepartmentDispatchActive(
  dept: FleetDepartment | null | undefined,
): dept is FleetDepartment & { status: 'active' | 'negotiating' } {
  return Boolean(
    dept && (dept.status === 'active' || dept.status === 'negotiating'),
  );
}

export function formatDepartmentDispatchActivity(dept: FleetDepartment): string {
  return `Department ${dept.name}: ${dept.status} dispatch`;
}

function parseTimestampMs(raw: string | undefined): number {
  if (!raw) return 0;
  const parsed = Date.parse(raw);
  return Number.isFinite(parsed) ? parsed : 0;
}

function isRoleLiveActiveForPod(
  role: string,
  activity: WorkerIncidentActivity | undefined,
): activity is WorkerIncidentActivity {
  if (!activity) return false;
  if (role === 'Security Gatekeeper') {
    return activity.status === 'working' || activity.status === 'error';
  }
  return ACTIVE_POD_EXECUTION_STATUSES.has(activity.status);
}

function hasPodLiveFieldExecution(
  dept: FleetDepartment,
  activitiesByTarget: ActivitiesByTargetMap | undefined,
): boolean {
  if (!dept.targetId || !activitiesByTarget) return false;
  const targetMap = activitiesByTarget[dept.targetId];
  if (!targetMap) return false;

  for (const role of Object.keys(FIELD_POD_STATION_BY_ROLE)) {
    if (isRoleLiveActiveForPod(role, targetMap[roleActivityKey(role)])) {
      return true;
    }
  }
  return false;
}

interface DeploymentCandidate {
  dept: FleetDepartment;
  podStation: string;
  isLive: boolean;
  status: WorkerStatus;
  activityLabel: string | undefined;
  activeTaskId: string | undefined;
  activeTaskTitle: string | undefined;
  errorMessage: string | undefined;
  updatedAtMs: number;
}

function compareCandidates(a: DeploymentCandidate, b: DeploymentCandidate): number {
  const priorityDiff = STATUS_PRIORITY[b.status] - STATUS_PRIORITY[a.status];
  if (priorityDiff !== 0) return priorityDiff;
  if (a.isLive !== b.isLive) return a.isLive ? -1 : 1;
  const timeDiff = b.updatedAtMs - a.updatedAtMs;
  if (timeDiff !== 0) return timeDiff;
  return a.dept.id < b.dept.id ? -1 : a.dept.id > b.dept.id ? 1 : 0;
}

function resolveActiveHqTargetActivity(
  role: string,
  repoDepts: readonly FleetDepartment[],
  activitiesByTarget: ActivitiesByTargetMap | undefined,
): { targetId: string; activity: WorkerIncidentActivity } | null {
  if (!activitiesByTarget) return null;

  const key = roleActivityKey(role);
  const matches: Array<{ dept: FleetDepartment; targetId: string; activity: WorkerIncidentActivity; updatedAtMs: number }> = [];

  for (const dept of repoDepts) {
    if (!dept.targetId) continue;
    const activity = activitiesByTarget[dept.targetId]?.[key];
    if (!activity || !ACTIVE_HQ_TARGET_STATUSES.has(activity.status)) continue;
    matches.push({
      dept,
      targetId: dept.targetId,
      activity,
      updatedAtMs: parseTimestampMs(activity.updatedAt),
    });
  }

  if (matches.length === 0) return null;
  matches.sort((a, b) => {
    const pDiff = STATUS_PRIORITY[b.activity.status] - STATUS_PRIORITY[a.activity.status];
    if (pDiff !== 0) return pDiff;
    const tDiff = b.updatedAtMs - a.updatedAtMs;
    if (tDiff !== 0) return tDiff;
    return a.dept.id < b.dept.id ? -1 : a.dept.id > b.dept.id ? 1 : 0;
  });

  const best = matches[0]!;
  return { targetId: best.targetId, activity: best.activity };
}

function buildPodConduitTone(
  dept: FleetDepartment,
  entries: readonly ScopedWorkerEntry[],
  hasActiveConduit: boolean,
): ConduitTone {
  if (!hasActiveConduit) return 'idle';
  if (entries.some((e) => e.worker.status === 'error')) return 'rose';
  if (
    entries.some((e) => e.worker.status === 'waiting') ||
    dept.status === 'negotiating'
  ) {
    return 'amber';
  }
  if (
    entries.some(
      (e) =>
        e.worker.status === 'collaborating' || e.worker.status === 'meeting',
    )
  ) {
    return 'sky';
  }
  return 'emerald';
}

function buildPodDeploymentEntry(
  worker: OfficeWorker,
  candidate: DeploymentCandidate,
  isHoloRelay: boolean,
): ScopedWorkerEntry {
  const deploymentMode: DeploymentMode = isHoloRelay ? 'holo_relay' : 'field';
  const scopedId = isHoloRelay
    ? `holo::${candidate.dept.id}::${worker.workerId}`
    : `${candidate.dept.id}::${worker.workerId}`;

  return {
    scopedId,
    deptId: candidate.dept.id,
    targetId: candidate.dept.targetId,
    baseWorkerId: worker.workerId,
    isHoloRelay,
    deploymentMode,
    worker: {
      ...worker,
      workerId: scopedId,
      baseWorkerId: worker.workerId,
      assignedDeptId: candidate.dept.id,
      assignedTargetId: candidate.dept.targetId,
      deploymentMode,
      isHoloRelay,
      department: candidate.dept.name,
      seatAnchorId: candidate.podStation,
      status: candidate.status,
      activityLabel: candidate.activityLabel,
      activeTaskId: candidate.activeTaskId,
      activeTaskTitle: candidate.activeTaskTitle,
      errorMessage: candidate.errorMessage,
    },
  };
}

function buildHqEntry(
  worker: OfficeWorker,
  hqDept: FleetDepartment | null,
  hqDeptId: string,
  hqTarget: { targetId: string; activity: WorkerIncidentActivity } | null,
): ScopedWorkerEntry {
  const scopedId = `${hqDeptId}::${worker.workerId}`;
  const liveActivity = hqTarget?.activity;
  const nextStatus = liveActivity?.status ?? worker.status;

  return {
    scopedId,
    deptId: hqDeptId,
    ...(hqTarget ? { targetId: hqTarget.targetId } : {}),
    baseWorkerId: worker.workerId,
    isHoloRelay: false,
    deploymentMode: 'hq',
    worker: {
      ...worker,
      workerId: scopedId,
      baseWorkerId: worker.workerId,
      assignedDeptId: hqDept?.id ?? hqDeptId,
      ...(hqTarget ? { assignedTargetId: hqTarget.targetId } : { assignedTargetId: undefined }),
      deploymentMode: 'hq',
      isHoloRelay: false,
      department: hqDept?.name ?? worker.department,
      status: nextStatus,
      activityLabel: liveActivity?.label ?? worker.activityLabel,
      activeTaskId: liveActivity?.incidentId ?? worker.activeTaskId,
      activeTaskTitle: liveActivity?.incidentTitle ?? worker.activeTaskTitle,
      errorMessage:
        nextStatus === 'error'
          ? (liveActivity?.message ?? worker.errorMessage)
          : undefined,
    },
  };
}

/**
 * Concept C campus deployment planner:
 * Guarantees strictly `workers.length` solid Chibis across Security HQ (`fleet_command`) and
 * all Service Pods (`repo_department`), deploying field specialists into active pods while
 * projecting secondary concurrent pods as `holo_relay` instances.
 */
export function buildCampusDeploymentPlan(
  departments: readonly FleetDepartment[],
  workers: readonly OfficeWorker[],
  activitiesByTarget?: ActivitiesByTargetMap,
): CampusDeploymentPlan {
  const entriesByDeptId = new Map<string, ScopedWorkerEntry[]>();
  const allEntries: ScopedWorkerEntry[] = [];
  const metaByScopedId = new Map<string, ScopedWorkerEntry>();
  const hqWorkerIds = new Set<string>();
  const podSummaryByDeptId = new Map<string, CampusPodSummary>();

  const fleetCommandDept =
    departments.find((d) => d.kind === 'fleet_command') ?? null;
  const repoDepts = departments.filter((d) => d.kind === 'repo_department');
  const hqDeptId = fleetCommandDept?.id ?? DEFAULT_HQ_DEPT_ID;

  for (const dept of departments) {
    entriesByDeptId.set(dept.id, []);
  }
  if (departments.length > 0 && !entriesByDeptId.has(hqDeptId)) {
    entriesByDeptId.set(hqDeptId, []);
  }

  const liveFieldByDeptId = new Map<string, boolean>();
  for (const dept of repoDepts) {
    liveFieldByDeptId.set(
      dept.id,
      hasPodLiveFieldExecution(dept, activitiesByTarget),
    );
  }

  const pushEntry = (entry: ScopedWorkerEntry) => {
    const bucket = entriesByDeptId.get(entry.deptId) ?? [];
    bucket.push(entry);
    entriesByDeptId.set(entry.deptId, bucket);
    allEntries.push(entry);
    metaByScopedId.set(entry.scopedId, entry);
  };

  for (const worker of workers) {
    const podStation = FIELD_POD_STATION_BY_ROLE[worker.role];
    const candidates: DeploymentCandidate[] = [];

    if (podStation && departments.length > 0) {
      for (const dept of repoDepts) {
        const targetMap = dept.targetId
          ? activitiesByTarget?.[dept.targetId]
          : undefined;
        const liveActivity = targetMap?.[roleActivityKey(worker.role)];

        if (isRoleLiveActiveForPod(worker.role, liveActivity)) {
          candidates.push({
            dept,
            podStation,
            isLive: true,
            status: liveActivity.status,
            activityLabel: liveActivity.label,
            activeTaskId: liveActivity.incidentId ?? worker.activeTaskId,
            activeTaskTitle: liveActivity.incidentTitle ?? worker.activeTaskTitle,
            errorMessage:
              liveActivity.status === 'error'
                ? (liveActivity.message ?? worker.errorMessage)
                : undefined,
            updatedAtMs:
              parseTimestampMs(liveActivity.updatedAt) ||
              parseTimestampMs(worker.lastUpdatedAt),
          });
          continue;
        }

        const podHasLive = liveFieldByDeptId.get(dept.id) ?? false;
        if (
          !podHasLive &&
          isDepartmentDispatchActive(dept) &&
          FALLBACK_DISPATCH_ROLES.has(worker.role) &&
          worker.status !== 'offline' &&
          worker.status !== 'unknown'
        ) {
          const fallbackStatus: WorkerStatus =
            worker.status === 'idle' || worker.status === 'completed'
              ? 'working'
              : worker.status;
          candidates.push({
            dept,
            podStation,
            isLive: false,
            status: fallbackStatus,
            activityLabel:
              worker.status === 'idle' || worker.status === 'completed'
                ? formatDepartmentDispatchActivity(dept)
                : (worker.activityLabel ?? formatDepartmentDispatchActivity(dept)),
            activeTaskId:
              worker.status === 'idle' || worker.status === 'completed'
                ? undefined
                : worker.activeTaskId,
            activeTaskTitle:
              worker.status === 'idle' || worker.status === 'completed'
                ? undefined
                : worker.activeTaskTitle,
            errorMessage:
              worker.status === 'error' ? worker.errorMessage : undefined,
            updatedAtMs: 0,
          });
        }
      }
    }

    if (candidates.length === 0) {
      hqWorkerIds.add(worker.workerId);
      if (departments.length > 0) {
        const hqTarget = resolveActiveHqTargetActivity(
          worker.role,
          repoDepts,
          activitiesByTarget,
        );
        pushEntry(buildHqEntry(worker, fleetCommandDept, hqDeptId, hqTarget));
      }
      continue;
    }

    candidates.sort(compareCandidates);
    const primary = candidates[0]!;
    pushEntry(buildPodDeploymentEntry(worker, primary, false));

    for (let i = 1; i < candidates.length; i++) {
      pushEntry(buildPodDeploymentEntry(worker, candidates[i]!, true));
    }
  }

  let anyRepoConduit = false;
  let hasRoseRepo = false;
  let hasAmberRepo = false;
  let hasSkyRepo = false;

  for (const dept of repoDepts) {
    const entries = entriesByDeptId.get(dept.id) ?? [];
    const solidCount = entries.filter((e) => !e.isHoloRelay).length;
    const holoCount = entries.filter((e) => e.isHoloRelay).length;
    const totalCount = entries.length;
    const hasActiveConduit = totalCount >= 1 || isDepartmentDispatchActive(dept);
    const conduitTone = buildPodConduitTone(dept, entries, hasActiveConduit);

    if (hasActiveConduit) anyRepoConduit = true;
    if (conduitTone === 'rose') hasRoseRepo = true;
    else if (conduitTone === 'amber') hasAmberRepo = true;
    else if (conduitTone === 'sky') hasSkyRepo = true;

    podSummaryByDeptId.set(dept.id, {
      deptId: dept.id,
      targetId: dept.targetId,
      solidCount,
      holoCount,
      totalCount,
      hasActiveConduit,
      conduitTone,
      activeWorkerRoles: entries.map((e) => e.worker.role),
    });
  }

  if (fleetCommandDept) {
    const hqEntries = entriesByDeptId.get(fleetCommandDept.id) ?? [];
    const hasActiveConduit =
      anyRepoConduit || isDepartmentDispatchActive(fleetCommandDept);
    const hasWaitingHq = hqEntries.some((e) => e.worker.status === 'waiting');
    const hasErrorHq = hqEntries.some((e) => e.worker.status === 'error');
    const conduitTone: ConduitTone = !hasActiveConduit
      ? 'idle'
      : hasRoseRepo || hasErrorHq
        ? 'rose'
        : hasAmberRepo ||
            hasWaitingHq ||
            fleetCommandDept.status === 'negotiating'
          ? 'amber'
          : hasSkyRepo
            ? 'sky'
            : 'emerald';

    podSummaryByDeptId.set(fleetCommandDept.id, {
      deptId: fleetCommandDept.id,
      targetId: fleetCommandDept.targetId,
      solidCount: hqEntries.length,
      holoCount: 0,
      totalCount: hqEntries.length,
      hasActiveConduit,
      conduitTone,
      activeWorkerRoles: hqEntries.map((e) => e.worker.role),
    });
  }

  return {
    entriesByDeptId,
    allEntries,
    metaByScopedId,
    hqWorkerIds,
    podSummaryByDeptId,
  };
}

function toBaseOfficeWorker(entry: ScopedWorkerEntry): OfficeWorker {
  return {
    ...entry.worker,
    workerId: entry.baseWorkerId,
    baseWorkerId: entry.baseWorkerId,
    assignedDeptId: entry.worker.assignedDeptId ?? entry.deptId,
    assignedTargetId: entry.worker.assignedTargetId ?? entry.targetId,
    deploymentMode: entry.deploymentMode,
    isHoloRelay: entry.isHoloRelay,
  };
}

export function resolveVisibleDepartmentWorkers(
  displayWorkers: readonly OfficeWorker[],
  departments: readonly FleetDepartment[],
  activeDepartmentId: string,
  activitiesByTarget?: ActivitiesByTargetMap,
): OfficeWorker[] {
  if (activeDepartmentId === 'all') {
    if (departments.length === 0) {
      return displayWorkers.map((worker) => ({
        ...worker,
        baseWorkerId: worker.workerId,
        assignedDeptId: worker.assignedDeptId,
        assignedTargetId: worker.assignedTargetId,
        deploymentMode: worker.deploymentMode ?? 'hq',
        isHoloRelay: false,
      }));
    }

    const plan = buildCampusDeploymentPlan(
      departments,
      displayWorkers,
      activitiesByTarget,
    );
    const solidByBaseId = new Map<string, ScopedWorkerEntry>();
    for (const entry of plan.allEntries) {
      if (!entry.isHoloRelay) {
        solidByBaseId.set(entry.baseWorkerId, entry);
      }
    }

    return displayWorkers.map((worker) => {
      const solid = solidByBaseId.get(worker.workerId);
      return solid
        ? toBaseOfficeWorker(solid)
        : {
            ...worker,
            baseWorkerId: worker.workerId,
            deploymentMode: 'hq',
            isHoloRelay: false,
          };
    });
  }

  const matchedDept =
    departments.find((d) => d.id === activeDepartmentId) ??
    (activeDepartmentId === 'fleet-command'
      ? departments.find((d) => d.kind === 'fleet_command')
      : undefined) ??
    null;

  const plan = buildCampusDeploymentPlan(
    departments,
    displayWorkers,
    activitiesByTarget,
  );

  if (
    activeDepartmentId === 'fleet-command' ||
    matchedDept?.kind === 'fleet_command'
  ) {
    const hqDeptId = matchedDept?.id ?? DEFAULT_HQ_DEPT_ID;
    const entries = plan.entriesByDeptId.get(hqDeptId) ?? [];
    return entries.filter((e) => !e.isHoloRelay).map(toBaseOfficeWorker);
  }

  if (!matchedDept) {
    return [];
  }

  const podEntries = plan.entriesByDeptId.get(matchedDept.id) ?? [];
  return podEntries.map(toBaseOfficeWorker);
}

function stripScopedWorkerPrefix(workerId: string): string {
  const idx = workerId.lastIndexOf('::');
  return idx >= 0 ? workerId.slice(idx + 2) : workerId;
}

export function resolveSelectedDepartmentWorker(params: {
  displayWorkers: readonly OfficeWorker[];
  visibleDepartmentWorkers: readonly OfficeWorker[];
  departments: readonly FleetDepartment[];
  activeDepartmentId: string;
  selectedWorkerId: string | null;
  selectedWorkerDeptId: string | null;
  activitiesByTarget?: ActivitiesByTargetMap;
}): OfficeWorker | null {
  const {
    displayWorkers,
    visibleDepartmentWorkers,
    departments,
    activeDepartmentId,
    selectedWorkerId,
    selectedWorkerDeptId,
    activitiesByTarget,
  } = params;

  if (!selectedWorkerId) return null;

  const normalizedSelectedId = stripScopedWorkerPrefix(selectedWorkerId);
  const visibleMatch =
    visibleDepartmentWorkers.find(
      (w) =>
        w.workerId === selectedWorkerId ||
        w.baseWorkerId === normalizedSelectedId ||
        w.workerId === normalizedSelectedId,
    ) ?? null;
  if (!visibleMatch) return null;

  const baseWorkerId = visibleMatch.baseWorkerId ?? visibleMatch.workerId;

  if (activeDepartmentId === 'all' && selectedWorkerDeptId && departments.length > 0) {
    const plan = buildCampusDeploymentPlan(
      departments,
      displayWorkers,
      activitiesByTarget,
    );
    const deptMatch = (plan.entriesByDeptId.get(selectedWorkerDeptId) ?? []).find(
      (entry) => entry.baseWorkerId === baseWorkerId,
    );
    if (deptMatch) {
      return toBaseOfficeWorker(deptMatch);
    }
  }

  return {
    ...visibleMatch,
    workerId: baseWorkerId,
    baseWorkerId,
    deploymentMode: visibleMatch.deploymentMode ?? 'hq',
    isHoloRelay: visibleMatch.isHoloRelay ?? false,
  };
}

export function resolvePreferredScopedWorkerId(
  baseWorkerId: string,
  activeDepartmentId: string,
  departments: readonly FleetDepartment[],
  metaByScopedId: ReadonlyMap<string, ScopedWorkerEntry>,
  allEntries: readonly ScopedWorkerEntry[],
): string | null {
  if (activeDepartmentId !== 'all') {
    const solidCandidate = `${activeDepartmentId}::${baseWorkerId}`;
    if (metaByScopedId.has(solidCandidate)) {
      return solidCandidate;
    }
    const holoCandidate = `holo::${activeDepartmentId}::${baseWorkerId}`;
    if (metaByScopedId.has(holoCandidate)) {
      return holoCandidate;
    }
    return null;
  }

  const activeRepo = departments.find(
    (dept) =>
      dept.kind === 'repo_department' &&
      isDepartmentDispatchActive(dept) &&
      metaByScopedId.has(`${dept.id}::${baseWorkerId}`),
  );
  if (activeRepo) {
    return `${activeRepo.id}::${baseWorkerId}`;
  }

  const primarySolid = allEntries.find(
    (entry) => entry.baseWorkerId === baseWorkerId && !entry.isHoloRelay,
  );
  if (primarySolid) {
    return primarySolid.scopedId;
  }

  const fallbackAny = allEntries.find(
    (entry) => entry.baseWorkerId === baseWorkerId,
  );
  return fallbackAny ? fallbackAny.scopedId : null;
}

export interface StageRoomSummary {
  roomId: StageRoomId;
  workerCount: number;
  activeCount: number;
  active: boolean;
  tone: ConduitTone;
  workerIds: string[];
  activeTargetIds: string[];
}

export interface WorkflowStagePlan {
  workers: OfficeWorker[];
  summaryByRoomId: ReadonlyMap<StageRoomId, StageRoomSummary>;
  roomByWorkerId: ReadonlyMap<string, StageRoomId>;
  workersByRoomId: ReadonlyMap<StageRoomId, OfficeWorker[]>;
}

const ACTIVE_STAGE_STATUSES: ReadonlySet<WorkerStatus> = new Set([
  'working',
  'collaborating',
  'meeting',
  'waiting',
  'error',
]);

export function resolveWorkerStageRoom(worker: OfficeWorker): StageRoomId {
  if (worker.stageRoom) return worker.stageRoom;
  switch (worker.status) {
    case 'meeting':
      return 'briefing_room';
    case 'collaborating':
      return 'duel_arena';
    case 'waiting':
      return 'approval_hub';
    case 'working':
      if (worker.role === 'Threat Intel Analyst') return 'radar_tower';
      if (worker.role === 'Triage & Hunt Analyst') return 'briefing_room';
      if (worker.role === 'Recon & Threat Modeler') return 'knowledge_lab';
      if (worker.role === 'Containment Officer') return 'shield_post';
      if (worker.role === 'Arbiter') return 'duel_arena';
      if (worker.role === 'Security Gatekeeper') return 'docker_station';
      return 'coding_bay';
    case 'completed':
      return worker.role === 'Security Gatekeeper' ? 'approval_hub' : 'lounge';
    case 'error':
      return worker.role === 'Security Gatekeeper' ? 'approval_hub' : 'duel_arena';
    case 'idle':
    case 'offline':
    case 'unknown':
    default:
      return 'lounge';
  }
}

function resolveStageTone(roomId: StageRoomId, workers: readonly OfficeWorker[]): ConduitTone {
  if (workers.some((w) => w.status === 'error')) return 'rose';
  if (workers.some((w) => w.status === 'waiting')) return 'amber';
  if (workers.some((w) => w.status === 'collaborating' || w.status === 'meeting')) {
    return roomId === 'duel_arena' ? 'rose' : 'sky';
  }
  if (workers.some((w) => w.status === 'working')) return 'emerald';
  if (workers.some((w) => w.status === 'completed')) return 'emerald';
  return 'idle';
}

/**
 * Builds the 9-room Workflow Stage deployment summary for the fixed 8 core Digital Workers.
 * Guarantees 1 physical Chibi per worker (zero holographic duplicates) and assigns each worker
 * to its active workflow stage room (or `lounge` when idle).
 */
export function buildWorkflowStagePlan(
  workers: readonly OfficeWorker[],
): WorkflowStagePlan {
  const workersByRoomId = new Map<StageRoomId, OfficeWorker[]>();
  const roomByWorkerId = new Map<string, StageRoomId>();
  for (const roomId of STAGE_ROOM_ORDER) {
    workersByRoomId.set(roomId, []);
  }

  const normalizedWorkers = workers.map((w) => {
    const roomId = resolveWorkerStageRoom(w);
    const enriched: OfficeWorker = {
      ...w,
      baseWorkerId: w.baseWorkerId ?? w.workerId,
      stageRoom: roomId,
      isHoloRelay: false,
      deploymentMode: roomId === 'lounge' ? 'hq' : 'field',
    };
    roomByWorkerId.set(enriched.workerId, roomId);
    workersByRoomId.get(roomId)?.push(enriched);
    return enriched;
  });

  const summaryByRoomId = new Map<StageRoomId, StageRoomSummary>();
  for (const roomId of STAGE_ROOM_ORDER) {
    const roomWorkers = workersByRoomId.get(roomId) ?? [];
    const activeWorkers = roomWorkers.filter((w) => ACTIVE_STAGE_STATUSES.has(w.status));
    const activeTargetIds = Array.from(
      new Set(
        roomWorkers
          .map((w) => w.assignedTargetId)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const active =
      roomId !== 'lounge' &&
      (activeWorkers.length > 0 || roomWorkers.some((w) => w.status === 'completed'));

    summaryByRoomId.set(roomId, {
      roomId,
      workerCount: roomWorkers.length,
      activeCount: activeWorkers.length,
      active,
      tone: active ? resolveStageTone(roomId, roomWorkers) : 'idle',
      workerIds: roomWorkers.map((w) => w.workerId),
      activeTargetIds,
    });
  }

  return {
    workers: normalizedWorkers,
    summaryByRoomId,
    roomByWorkerId,
    workersByRoomId,
  };
}

export function resolveStageRoomForTarget(
  targetId: string,
  workers: readonly OfficeWorker[],
): StageRoomId | null {
  const matching = workers
    .filter((w) => w.assignedTargetId === targetId)
    .sort((a, b) => STATUS_PRIORITY[b.status] - STATUS_PRIORITY[a.status]);
  const top = matching[0];
  return top ? resolveWorkerStageRoom(top) : null;
}
