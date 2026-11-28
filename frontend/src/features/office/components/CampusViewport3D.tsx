import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type Ref,
} from 'react';
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import type { CrossServiceLink } from '@/shared/api/fleetGraphApi';
import { cn } from '@/shared/lib/cn';
import { isUiMotionActive } from '@/shared/lib/uiMotionGate';
import {
  computeCampusOverviewCamera,
  computeCampusPlacements,
  getDepartmentDisplayLabel,
  type CampusDepartment,
} from '../layout/campusGrid';
import { OFFICE_STATUS_META } from '../model/tokens';
import type { OfficeWorker } from '../model/types';
import { OfficeAgentManager } from '../scene/agentManager';
import {
  buildCampusConduitsAndFloor,
  type CampusConduitsHandle,
  type CampusIslandPlacement,
  type ConduitMidpointAnchor,
} from '../scene/campusConduits';
import {
  buildModernTechOfficeScene,
  buildServicePodScene,
  createToonGradientMap,
} from '../scene/officeGeometry';
import {
  buildCampusDeploymentPlan,
  resolvePreferredScopedWorkerId,
  type ActivitiesByTargetMap,
  type CampusPodSummary,
  type ConduitTone,
  type ScopedWorkerEntry,
} from '../state/departmentRoster';
import type { OfficeViewportHandle } from './OfficeViewport3D';

export interface CampusViewport3DProps {
  ref?: Ref<OfficeViewportHandle>;
  departments: readonly CampusDepartment[];
  links: readonly CrossServiceLink[];
  workers: readonly OfficeWorker[];
  activitiesByTarget?: ActivitiesByTargetMap;
  activeDepartmentId: string;
  selectedWorkerId: string | null;
  hoveredWorkerId: string | null;
  reducedMotion: boolean;
  onSelectDepartment: (deptId: string) => void;
  onSelectWorker: (workerId: string | null, deptId?: string | null) => void;
  onHoverWorker: (workerId: string | null) => void;
}

interface RoomRuntime {
  deptId: string;
  roomGroup: THREE.Group;
  officeScene: { dispose: () => void };
  agentManager: OfficeAgentManager;
  warmLight: THREE.PointLight;
}

interface FocusTween {
  targetPos: THREE.Vector3;
  targetZoom: number;
}

const BASE_FRUSTUM_HEIGHT = 46;
const ISO_OFFSET = new THREE.Vector3(42, 36, 42);
const FOCUS_ROOM_ZOOM = 2.02;
const FOCUS_WORKER_ZOOM = 2.25;
const MIN_ZOOM = 0.38;
const MAX_ZOOM = 3.0;
const LOD_ZOOM_THRESHOLD = 1.35;

const RED_TEAM_ROLES: ReadonlySet<string> = new Set(['Red Team Operator']);

const isRedTeam = (role: string): boolean => RED_TEAM_ROLES.has(role);

function projectWorldToScreen(
  worldPos: THREE.Vector3,
  camera: THREE.Camera,
  width: number,
  height: number,
): { x: number; y: number; visible: boolean } {
  const projected = worldPos.project(camera);
  const visible =
    projected.z >= -1 &&
    projected.z <= 1 &&
    projected.x >= -1.08 &&
    projected.x <= 1.08 &&
    projected.y >= -1.08 &&
    projected.y <= 1.08;
  return {
    x: ((projected.x + 1) / 2) * width,
    y: ((-projected.y + 1) / 2) * height,
    visible,
  };
}

function doesScopedIdBelongToDept(
  scopedId: string | null,
  deptId: string,
  metaByScopedId: ReadonlyMap<string, ScopedWorkerEntry>,
): boolean {
  if (!scopedId) return false;
  const meta = metaByScopedId.get(scopedId);
  if (meta) {
    return meta.deptId === deptId;
  }
  return (
    scopedId.startsWith(`${deptId}::`) ||
    scopedId.startsWith(`holo::${deptId}::`)
  );
}

function getConduitDotClass(
  tone: ConduitTone | undefined,
  deptStatus: CampusDepartment['status'],
  isCommand: boolean,
): string {
  if (tone === 'rose') return 'bg-[#fb7185]';
  if (tone === 'amber' || deptStatus === 'negotiating') {
    return 'bg-[#fbbf24] animate-pulse';
  }
  if (tone === 'emerald' || deptStatus === 'active') return 'bg-[#34d399]';
  if (tone === 'sky') return 'bg-[#38bdf8]';
  return isCommand ? 'bg-zinc-400' : 'bg-zinc-600';
}

export function CampusViewport3D({
  ref,
  departments,
  links,
  workers,
  activitiesByTarget,
  activeDepartmentId,
  selectedWorkerId,
  hoveredWorkerId,
  reducedMotion,
  onSelectDepartment,
  onSelectWorker,
  onHoverWorker,
}: CampusViewport3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  const labelNodesRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const deptBadgeNodesRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const conduitPillNodesRef = useRef<Map<string, HTMLDivElement>>(new Map());

  const sceneRef = useRef<THREE.Scene | null>(null);
  const campusRootRef = useRef<THREE.Group | null>(null);
  const cameraRef = useRef<THREE.OrthographicCamera | null>(null);
  const controlsRef = useRef<MapControls | null>(null);
  const gradientMapRef = useRef<THREE.DataTexture | null>(null);
  const roomsRef = useRef<RoomRuntime[]>([]);
  const conduitsRef = useRef<CampusConduitsHandle | null>(null);
  const focusTweenRef = useRef<FocusTween | null>(null);

  const [selectedScopedId, setSelectedScopedId] = useState<string | null>(null);
  const [hoveredScopedId, setHoveredScopedId] = useState<string | null>(null);

  const reducedMotionRef = useRef(reducedMotion);
  const activeDeptIdRef = useRef(activeDepartmentId);
  const selectedBaseIdRef = useRef(selectedWorkerId);
  const hoveredBaseIdRef = useRef(hoveredWorkerId);
  const selectedScopedIdRef = useRef<string | null>(null);
  const hoveredScopedIdRef = useRef<string | null>(null);
  const suppressNextDeptFlyRef = useRef(false);

  const onSelectDeptRef = useRef(onSelectDepartment);
  const onSelectWorkerRef = useRef(onSelectWorker);
  const onHoverWorkerRef = useRef(onHoverWorker);

  const roomTopologyKey = useMemo(
    () =>
      departments
        .map((d) => `${d.id}:${d.kind}:${d.language ?? 'other'}`)
        .join('|'),
    [departments],
  );

  const placements = useMemo<CampusIslandPlacement[]>(
    () => computeCampusPlacements(departments),
    [departments],
  );
  const overviewCamera = useMemo(
    () => computeCampusOverviewCamera(placements),
    [placements],
  );
  const overviewCameraRef = useRef(overviewCamera);

  const deploymentPlan = useMemo(
    () => buildCampusDeploymentPlan(departments, workers, activitiesByTarget),
    [departments, workers, activitiesByTarget],
  );

  const scopedData = useMemo(() => {
    const byDept = new Map<string, OfficeWorker[]>();
    const primaryEntryByBaseId = new Map<string, ScopedWorkerEntry>();

    for (const [deptId, entries] of deploymentPlan.entriesByDeptId) {
      byDept.set(
        deptId,
        entries.map((e) => e.worker),
      );
    }

    for (const entry of deploymentPlan.allEntries) {
      if (!entry.isHoloRelay) {
        primaryEntryByBaseId.set(entry.baseWorkerId, entry);
      } else if (!primaryEntryByBaseId.has(entry.baseWorkerId)) {
        primaryEntryByBaseId.set(entry.baseWorkerId, entry);
      }
    }

    return {
      byDept,
      allEntries: deploymentPlan.allEntries,
      metaByScopedId: deploymentPlan.metaByScopedId,
      primaryEntryByBaseId,
      podSummaryByDeptId: deploymentPlan.podSummaryByDeptId,
    };
  }, [deploymentPlan]);

  const conduitStateKey = useMemo(
    () =>
      [
        placements
          .map(
            (p) =>
              `${p.dept.id}:${p.dept.kind}:${p.dept.targetId ?? ''}:${p.dept.status}:${p.x}:${p.z}`,
          )
          .join('|'),
        links
          .map(
            (l) =>
              `${l.producerServiceId}->${l.consumerServiceId}:${l.protocol}`,
          )
          .join('|'),
        Array.from(deploymentPlan.podSummaryByDeptId.values())
          .map(
            (s) =>
              `${s.deptId}:${s.hasActiveConduit ? 1 : 0}:${s.conduitTone}:${s.solidCount}:${s.holoCount}`,
          )
          .join('|'),
      ].join('::'),
    [placements, links, deploymentPlan.podSummaryByDeptId],
  );

  const effectiveSelectedScopedId = useMemo<string | null>(() => {
    if (!selectedWorkerId) return null;
    if (scopedData.metaByScopedId.has(selectedWorkerId)) {
      return selectedWorkerId;
    }
    if (activeDepartmentId !== 'all') {
      const solidScoped = `${activeDepartmentId}::${selectedWorkerId}`;
      if (scopedData.metaByScopedId.has(solidScoped)) {
        return solidScoped;
      }
      const holoScoped = `holo::${activeDepartmentId}::${selectedWorkerId}`;
      if (scopedData.metaByScopedId.has(holoScoped)) {
        return holoScoped;
      }
      return null;
    }
    if (selectedScopedId) {
      const meta = scopedData.metaByScopedId.get(selectedScopedId);
      if (meta && meta.baseWorkerId === selectedWorkerId) {
        return selectedScopedId;
      }
    }
    return (
      scopedData.primaryEntryByBaseId.get(selectedWorkerId)?.scopedId ??
      resolvePreferredScopedWorkerId(
        selectedWorkerId,
        activeDepartmentId,
        departments,
        scopedData.metaByScopedId,
        scopedData.allEntries,
      )
    );
  }, [
    selectedWorkerId,
    activeDepartmentId,
    selectedScopedId,
    departments,
    scopedData,
  ]);

  const effectiveHoveredScopedId = useMemo<string | null>(() => {
    if (!hoveredWorkerId) return null;
    if (scopedData.metaByScopedId.has(hoveredWorkerId)) {
      return hoveredWorkerId;
    }
    if (hoveredScopedId) {
      const meta = scopedData.metaByScopedId.get(hoveredScopedId);
      if (meta && meta.baseWorkerId === hoveredWorkerId) {
        return hoveredScopedId;
      }
    }
    return (
      scopedData.primaryEntryByBaseId.get(hoveredWorkerId)?.scopedId ??
      resolvePreferredScopedWorkerId(
        hoveredWorkerId,
        activeDepartmentId,
        departments,
        scopedData.metaByScopedId,
        scopedData.allEntries,
      )
    );
  }, [
    hoveredWorkerId,
    activeDepartmentId,
    hoveredScopedId,
    departments,
    scopedData,
  ]);

  const scopedDataRef = useRef(scopedData);
  const podSummaryByDeptIdRef = useRef<ReadonlyMap<string, CampusPodSummary>>(
    deploymentPlan.podSummaryByDeptId,
  );
  const placementsRef = useRef(placements);
  const linksRef = useRef(links);

  const conduitAnchors = useMemo<ConduitMidpointAnchor[]>(() => {
    const placementByKey = new Map<string, CampusIslandPlacement>();
    for (const p of placements) {
      placementByKey.set(p.dept.id, p);
      if (p.dept.targetId) {
        placementByKey.set(p.dept.targetId, p);
      }
    }

    const anchors: ConduitMidpointAnchor[] = [];
    const pairSeenCount = new Map<string, number>();

    links.forEach((link, idx) => {
      const from = placementByKey.get(link.producerServiceId);
      const to = placementByKey.get(link.consumerServiceId);
      if (!from || !to || from.dept.id === to.dept.id) return;

      const pairKey = [from.dept.id, to.dept.id].sort().join('::');
      const pairIdx = pairSeenCount.get(pairKey) ?? 0;
      pairSeenCount.set(pairKey, pairIdx + 1);

      const fromPortX =
        from.dept.kind === 'fleet_command'
          ? from.x
          : from.x + 2.2 + (pairIdx % 2 === 0 ? 0 : -0.35);
      const toPortX =
        to.dept.kind === 'fleet_command'
          ? to.x
          : to.x + 2.2 + (pairIdx % 2 === 0 ? 0 : 0.35);
      const laneZ = Math.max(-3.5, Math.min(-0.5, -0.9 - ((idx + pairIdx) % 4) * 0.42));
      const color =
        link.protocol === 'http'
          ? '#38bdf8'
          : link.protocol === 'kafka'
            ? '#34d399'
            : '#e4e4e7';
      const fromSummary = deploymentPlan.podSummaryByDeptId.get(from.dept.id);
      const toSummary = deploymentPlan.podSummaryByDeptId.get(to.dept.id);
      const active = Boolean(
        fromSummary?.hasActiveConduit ||
          toSummary?.hasActiveConduit ||
          from.dept.status === 'active' ||
          from.dept.status === 'negotiating' ||
          to.dept.status === 'active' ||
          to.dept.status === 'negotiating',
      );

      anchors.push({
        id: `${link.producerServiceId}->${link.consumerServiceId}:${link.protocol}:${idx}`,
        label: link.protocol.toUpperCase(),
        color,
        x: (fromPortX + toPortX) * 0.5,
        y: 0.25,
        z: laneZ,
        active,
      });
    });

    return anchors;
  }, [placements, links, deploymentPlan.podSummaryByDeptId]);

  const applyCameraTarget = useCallback(
    (
      targetX: number,
      targetZ: number,
      targetZoom: number,
      instant = false,
    ) => {
      const camera = cameraRef.current;
      const controls = controlsRef.current;
      if (!camera || !controls) return;

      const nextTarget = new THREE.Vector3(targetX, 0, targetZ);
      if (instant || reducedMotionRef.current) {
        const offset = camera.position.clone().sub(controls.target);
        controls.target.copy(nextTarget);
        camera.position.copy(nextTarget).add(offset);
        camera.zoom = targetZoom;
        camera.updateProjectionMatrix();
        focusTweenRef.current = null;
        return;
      }

      focusTweenRef.current = {
        targetPos: nextTarget,
        targetZoom,
      };
    },
    [],
  );

  const resetCameraToOverview = useCallback((instant = false) => {
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;

    const { targetX, targetZ, zoom } = computeCampusOverviewCamera(
      placementsRef.current,
    );
    const overviewTarget = new THREE.Vector3(targetX, 0, targetZ);

    if (instant || reducedMotionRef.current) {
      controls.target.copy(overviewTarget);
      camera.position.copy(overviewTarget).add(ISO_OFFSET);
      camera.zoom = zoom;
      camera.updateProjectionMatrix();
      focusTweenRef.current = null;
      return;
    }

    focusTweenRef.current = {
      targetPos: overviewTarget,
      targetZoom: zoom,
    };
  }, []);

  const focusScopedWorker = useCallback(
    (scopedId: string) => {
      for (const room of roomsRef.current) {
        const pos = room.agentManager.getWorkerWorldPosition(scopedId);
        if (pos) {
          applyCameraTarget(pos.x, pos.z, FOCUS_WORKER_ZOOM);
          return true;
        }
      }
      return false;
    },
    [applyCameraTarget],
  );

  const resolveFocusScopedId = useCallback((workerId: string): string | null => {
    const data = scopedDataRef.current;
    if (data.metaByScopedId.has(workerId)) {
      return workerId;
    }
    if (activeDeptIdRef.current !== 'all') {
      const inActivePod = resolvePreferredScopedWorkerId(
        workerId,
        activeDeptIdRef.current,
        placementsRef.current.map((p) => p.dept),
        data.metaByScopedId,
        data.allEntries,
      );
      if (inActivePod) return inActivePod;
    }
    return (
      data.primaryEntryByBaseId.get(workerId)?.scopedId ??
      resolvePreferredScopedWorkerId(
        workerId,
        activeDeptIdRef.current,
        placementsRef.current.map((p) => p.dept),
        data.metaByScopedId,
        data.allEntries,
      )
    );
  }, []);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    onSelectDeptRef.current = onSelectDepartment;
  }, [onSelectDepartment]);

  useEffect(() => {
    onSelectWorkerRef.current = onSelectWorker;
  }, [onSelectWorker]);

  useEffect(() => {
    onHoverWorkerRef.current = onHoverWorker;
  }, [onHoverWorker]);

  useEffect(() => {
    scopedDataRef.current = scopedData;
  }, [scopedData]);

  useEffect(() => {
    podSummaryByDeptIdRef.current = deploymentPlan.podSummaryByDeptId;
  }, [deploymentPlan.podSummaryByDeptId]);

  useEffect(() => {
    placementsRef.current = placements;
  }, [placements]);

  useEffect(() => {
    overviewCameraRef.current = overviewCamera;
  }, [overviewCamera]);

  useEffect(() => {
    linksRef.current = links;
  }, [links]);

  useEffect(() => {
    if (
      activeDepartmentId !== 'all' &&
      !departments.some((d) => d.id === activeDepartmentId)
    ) {
      onSelectDepartment('all');
      resetCameraToOverview(false);
    }
  }, [departments, activeDepartmentId, onSelectDepartment, resetCameraToOverview]);

  const prevFlyKeyRef = useRef<string | null>(null);
  useEffect(() => {
    activeDeptIdRef.current = activeDepartmentId;
    if (!cameraRef.current || !controlsRef.current) {
      return;
    }
    const targetPlacement =
      activeDepartmentId === 'all'
        ? undefined
        : placements.find((p) => p.dept.id === activeDepartmentId);
    const nextFlyKey =
      activeDepartmentId === 'all'
        ? 'all'
        : targetPlacement
          ? `${activeDepartmentId}:${targetPlacement.x}:${targetPlacement.z}`
          : null;

    const isInitial = prevFlyKeyRef.current === null;
    if (nextFlyKey === prevFlyKeyRef.current) {
      return;
    }
    if (nextFlyKey !== null) {
      prevFlyKeyRef.current = nextFlyKey;
    }

    if (suppressNextDeptFlyRef.current) {
      suppressNextDeptFlyRef.current = false;
      return;
    }

    if (isInitial && activeDepartmentId === 'all') {
      return;
    }

    if (activeDepartmentId === 'all') {
      resetCameraToOverview(false);
      return;
    }

    if (targetPlacement) {
      applyCameraTarget(
        targetPlacement.x - 1.8,
        targetPlacement.z + 1.2,
        FOCUS_ROOM_ZOOM,
        false,
      );
    }
  }, [activeDepartmentId, placements, applyCameraTarget, resetCameraToOverview]);

  useEffect(() => {
    selectedBaseIdRef.current = selectedWorkerId;
    selectedScopedIdRef.current = effectiveSelectedScopedId;

    for (const room of roomsRef.current) {
      const matchesDept = doesScopedIdBelongToDept(
        effectiveSelectedScopedId,
        room.deptId,
        scopedDataRef.current.metaByScopedId,
      );
      room.agentManager.setSelectedWorker(
        matchesDept ? effectiveSelectedScopedId : null,
      );
    }
  }, [selectedWorkerId, effectiveSelectedScopedId]);

  useEffect(() => {
    hoveredBaseIdRef.current = hoveredWorkerId;
    hoveredScopedIdRef.current = effectiveHoveredScopedId;

    for (const room of roomsRef.current) {
      const matchesDept = doesScopedIdBelongToDept(
        effectiveHoveredScopedId,
        room.deptId,
        scopedDataRef.current.metaByScopedId,
      );
      room.agentManager.setHoveredWorker(
        matchesDept ? effectiveHoveredScopedId : null,
      );
    }
  }, [hoveredWorkerId, effectiveHoveredScopedId]);

  useEffect(() => {
    for (const room of roomsRef.current) {
      const roomWorkers = scopedData.byDept.get(room.deptId) ?? [];
      room.agentManager.syncWorkers(roomWorkers, !reducedMotion);
    }
  }, [scopedData, reducedMotion]);

  useImperativeHandle(
    ref,
    () => ({
      focusWorker: (workerId: string) => {
        const scopedId = resolveFocusScopedId(workerId);
        if (!scopedId) return;
        selectedScopedIdRef.current = scopedId;
        setSelectedScopedId(scopedId);
        for (const room of roomsRef.current) {
          const matchesDept = doesScopedIdBelongToDept(
            scopedId,
            room.deptId,
            scopedDataRef.current.metaByScopedId,
          );
          room.agentManager.setSelectedWorker(matchesDept ? scopedId : null);
        }
        focusScopedWorker(scopedId);
      },
      resetOverview: () => {
        if (activeDeptIdRef.current !== 'all') {
          onSelectDeptRef.current('all');
        }
        resetCameraToOverview(false);
      },
    }),
    [focusScopedWorker, resetCameraToOverview, resolveFocusScopedId],
  );

  // Mount WebGLRenderer, EffectComposer, MapControls, neutral studio lighting, and render loop once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(64, container.clientWidth);
    const height = Math.max(64, container.clientHeight);
    const aspect = width / height;
    let viewW = width;
    let viewH = height;

    const domProjectionCache = new Map<
      HTMLElement,
      { shown: boolean; x: number; y: number }
    >();
    const applyProjectedStyle = (
      el: HTMLElement,
      shown: boolean,
      displayWhenShown: 'flex' | 'inline-flex',
      x: number,
      y: number,
      anchorTranslate: string,
    ) => {
      if (!shown) {
        const prev = domProjectionCache.get(el);
        if (prev && !prev.shown && el.style.display === 'none') return;
        domProjectionCache.set(el, { shown: false, x: 0, y: 0 });
        el.style.display = 'none';
        return;
      }
      const rx = Math.round(x);
      const ry = Math.round(y);
      const prev = domProjectionCache.get(el);
      if (
        prev &&
        prev.shown &&
        prev.x === rx &&
        prev.y === ry &&
        el.style.display === displayWhenShown
      ) {
        return;
      }
      domProjectionCache.set(el, { shown: true, x: rx, y: ry });
      if (el.style.display !== displayWhenShown) {
        el.style.display = displayWhenShown;
      }
      el.style.transform = `translate3d(${rx}px, ${ry}px, 0) ${anchorTranslate}`;
    };

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0d0d12');
    sceneRef.current = scene;

    const campusRoot = new THREE.Group();
    campusRoot.name = 'CampusWorldRoot';
    scene.add(campusRoot);
    campusRootRef.current = campusRoot;

    const gradientMap = createToonGradientMap();
    gradientMapRef.current = gradientMap;

    // Balanced multi-angle Titanium-Zinc Studio Lighting (prevents Chibi/floor over-exposure)
    const hemiLight = new THREE.HemisphereLight(0xe4e4e7, 0x3f3f4a, 1.12);
    const keyLight = new THREE.DirectionalLight(0xf4f4f5, 1.18);
    keyLight.position.set(36, 52, 28);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.left = -52;
    keyLight.shadow.camera.right = 52;
    keyLight.shadow.camera.top = 40;
    keyLight.shadow.camera.bottom = -40;
    keyLight.shadow.camera.near = 5;
    keyLight.shadow.camera.far = 150;
    keyLight.shadow.bias = -0.001;
    keyLight.shadow.normalBias = 0.04;
    keyLight.shadow.intensity = 0.28;

    const rimLight = new THREE.DirectionalLight(0xe4e4e7, 0.45);
    rimLight.position.set(-28, 26, -28);

    const frontFillLight = new THREE.DirectionalLight(0xf4f4f5, 0.28);
    frontFillLight.position.set(-20, 30, 34);
    scene.add(hemiLight, keyLight, rimLight, frontFillLight);

    const initialOverview = overviewCameraRef.current;
    const initialDeptPlacement =
      activeDeptIdRef.current !== 'all'
        ? placementsRef.current.find((p) => p.dept.id === activeDeptIdRef.current)
        : undefined;
    const initialTarget = initialDeptPlacement
      ? new THREE.Vector3(
          initialDeptPlacement.x - 1.8,
          0,
          initialDeptPlacement.z + 1.2,
        )
      : new THREE.Vector3(
          initialOverview.targetX,
          0,
          initialOverview.targetZ,
        );
    const initialZoom = initialDeptPlacement
      ? FOCUS_ROOM_ZOOM
      : initialOverview.zoom;
    if (initialDeptPlacement) {
      prevFlyKeyRef.current = `${activeDeptIdRef.current}:${initialDeptPlacement.x}:${initialDeptPlacement.z}`;
    } else if (activeDeptIdRef.current === 'all') {
      prevFlyKeyRef.current = 'all';
    }
    const camera = new THREE.OrthographicCamera(
      (-BASE_FRUSTUM_HEIGHT * aspect) / 2,
      (BASE_FRUSTUM_HEIGHT * aspect) / 2,
      BASE_FRUSTUM_HEIGHT / 2,
      -BASE_FRUSTUM_HEIGHT / 2,
      1,
      260,
    );
    camera.position.copy(initialTarget).add(ISO_OFFSET);
    camera.zoom = initialZoom;
    camera.lookAt(initialTarget);
    camera.updateProjectionMatrix();
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
    });
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    renderer.setClearColor('#0d0d12', 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.cursor = 'grab';
    container.appendChild(canvas);

    const renderTarget = new THREE.WebGLRenderTarget(
      Math.max(64, Math.floor(width * dpr)),
      Math.max(64, Math.floor(height * dpr)),
      {
        samples: 4,
        type: THREE.HalfFloatType,
      },
    );
    const composer = new EffectComposer(renderer, renderTarget);
    composer.setPixelRatio(dpr);
    composer.setSize(width, height);

    const renderPass = new RenderPass(scene, camera);
    const bloomPass = new UnrealBloomPass(
      new THREE.Vector2(width, height),
      0.12,
      0.32,
      0.98,
    );
    const outputPass = new OutputPass();
    composer.addPass(renderPass);
    composer.addPass(bloomPass);
    bloomPass.setSize(width, height);
    composer.addPass(outputPass);

    const controls = new MapControls(camera, canvas);
    controls.target.copy(initialTarget);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.screenSpacePanning = false;
    controls.minZoom = MIN_ZOOM;
    controls.maxZoom = MAX_ZOOM;
    controls.zoomSpeed = 0.9;
    controls.minPolarAngle = Math.PI / 5.5;
    controls.maxPolarAngle = Math.PI / 2.6;
    controls.minAzimuthAngle = -Math.PI / 6;
    controls.maxAzimuthAngle = Math.PI / 2 + Math.PI / 6;
    controlsRef.current = controls;

    const timer = new THREE.Timer();
    timer.connect(document);

    const raycaster = new THREE.Raycaster();
    const pointerVec = new THREE.Vector2();
    const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const planeHitVec = new THREE.Vector3();
    const badgeWorldVec = new THREE.Vector3();
    const pillWorldVec = new THREE.Vector3();

    let downPos: { x: number; y: number } | null = null;

    const computeNdc = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
        y: -((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
      };
    };

    const pickAcrossRooms = (ndcX: number, ndcY: number): string | null => {
      for (const room of roomsRef.current) {
        const hitId = room.agentManager.pickWorkerAtNdc(ndcX, ndcY, camera);
        if (hitId) return hitId;
      }
      return null;
    };

    const interruptTween = () => {
      focusTweenRef.current = null;
    };

    const handlePointerDown = (event: PointerEvent) => {
      interruptTween();
      if (event.button === 0) {
        downPos = { x: event.clientX, y: event.clientY };
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      const ndc = computeNdc(event);
      const hitScopedId = pickAcrossRooms(ndc.x, ndc.y);
      canvas.style.cursor = hitScopedId
        ? 'pointer'
        : event.buttons !== 0
          ? 'grabbing'
          : 'grab';

      if (hitScopedId !== hoveredScopedIdRef.current) {
        hoveredScopedIdRef.current = hitScopedId;
        setHoveredScopedId(hitScopedId);
        for (const room of roomsRef.current) {
          const matchesDept = doesScopedIdBelongToDept(
            hitScopedId,
            room.deptId,
            scopedDataRef.current.metaByScopedId,
          );
          room.agentManager.setHoveredWorker(matchesDept ? hitScopedId : null);
        }
        const meta = hitScopedId
          ? scopedDataRef.current.metaByScopedId.get(hitScopedId)
          : null;
        const nextBaseId = meta?.baseWorkerId ?? null;
        if (nextBaseId !== hoveredBaseIdRef.current) {
          onHoverWorkerRef.current(nextBaseId);
        }
      }
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (event.button !== 0 || !downPos) {
        downPos = null;
        return;
      }
      const moveDist = Math.hypot(
        event.clientX - downPos.x,
        event.clientY - downPos.y,
      );
      downPos = null;

      if (moveDist <= 5) {
        const ndc = computeNdc(event);
        const hitScopedId = pickAcrossRooms(ndc.x, ndc.y);
        if (hitScopedId) {
          const meta = scopedDataRef.current.metaByScopedId.get(hitScopedId);
          if (meta) {
            selectedScopedIdRef.current = hitScopedId;
            setSelectedScopedId(hitScopedId);
            for (const room of roomsRef.current) {
              const matchesDept = doesScopedIdBelongToDept(
                hitScopedId,
                room.deptId,
                scopedDataRef.current.metaByScopedId,
              );
              room.agentManager.setSelectedWorker(
                matchesDept ? hitScopedId : null,
              );
            }
            onSelectWorkerRef.current(meta.baseWorkerId, meta.deptId);
            if (
              activeDeptIdRef.current !== 'all' &&
              activeDeptIdRef.current !== meta.deptId
            ) {
              suppressNextDeptFlyRef.current = true;
              onSelectDeptRef.current(meta.deptId);
            }
            focusScopedWorker(hitScopedId);
          }
        } else {
          selectedScopedIdRef.current = null;
          setSelectedScopedId(null);
          for (const room of roomsRef.current) {
            room.agentManager.setSelectedWorker(null);
          }
          onSelectWorkerRef.current(null, null);
        }
      }
    };

    const handlePointerLeave = () => {
      canvas.style.cursor = 'grab';
      hoveredScopedIdRef.current = null;
      setHoveredScopedId(null);
      for (const room of roomsRef.current) {
        room.agentManager.setHoveredWorker(null);
      }
      if (hoveredBaseIdRef.current !== null) {
        onHoverWorkerRef.current(null);
      }
    };

    const handleDoubleClick = (event: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      pointerVec.set(
        ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
        -((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
      );
      raycaster.setFromCamera(pointerVec, camera);
      if (raycaster.ray.intersectPlane(groundPlane, planeHitVec) !== null) {
        for (const p of placementsRef.current) {
          if (
            Math.abs(planeHitVec.x - p.x) <= 13.8 &&
            Math.abs(planeHitVec.z - p.z) <= 9.8
          ) {
            onSelectDeptRef.current(p.dept.id);
            return;
          }
        }
      }
    };

    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('pointerleave', handlePointerLeave);
    canvas.addEventListener('dblclick', handleDoubleClick);
    canvas.addEventListener('wheel', interruptTween, { passive: true });

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      const safeW = Math.max(
        64,
        Math.floor(entry ? entry.contentRect.width : container.clientWidth),
      );
      const safeH = Math.max(
        64,
        Math.floor(entry ? entry.contentRect.height : container.clientHeight),
      );
      viewW = safeW;
      viewH = safeH;
      const nextAspect = safeW / safeH;

      camera.left = (-BASE_FRUSTUM_HEIGHT * nextAspect) / 2;
      camera.right = (BASE_FRUSTUM_HEIGHT * nextAspect) / 2;
      camera.top = BASE_FRUSTUM_HEIGHT / 2;
      camera.bottom = -BASE_FRUSTUM_HEIGHT / 2;
      camera.updateProjectionMatrix();

      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      renderer.setPixelRatio(nextDpr);
      renderer.setSize(safeW, safeH, false);
      composer.setPixelRatio(nextDpr);
      composer.setSize(safeW, safeH);
      bloomPass.setSize(safeW, safeH);
    });
    resizeObserver.observe(container);

    const animate = () => {
      if (document.hidden) return;
      timer.update();
      if (
        isUiMotionActive() &&
        downPos === null &&
        focusTweenRef.current === null
      ) {
        return;
      }
      const delta = timer.getDelta();
      const elapsedSec = timer.getElapsed();
      const isReduced = reducedMotionRef.current;

      // Update camera fly-to tween
      const tween = focusTweenRef.current;
      if (tween) {
        const alpha = Math.min(1, delta * 7.0);
        const offset = camera.position.clone().sub(controls.target);
        controls.target.lerp(tween.targetPos, alpha);
        camera.position.copy(controls.target).add(offset);
        camera.zoom = THREE.MathUtils.lerp(camera.zoom, tween.targetZoom, alpha);
        camera.updateProjectionMatrix();

        if (
          controls.target.distanceTo(tween.targetPos) < 0.04 &&
          Math.abs(camera.zoom - tween.targetZoom) < 0.015
        ) {
          controls.target.copy(tween.targetPos);
          camera.position.copy(tween.targetPos).add(offset);
          camera.zoom = tween.targetZoom;
          camera.updateProjectionMatrix();
          focusTweenRef.current = null;
        }
      }

      controls.update(delta);

      // Keep target clamped to campus footprint while preserving camera offset
      let minBoundX = -58;
      let maxBoundX = 58;
      let minBoundZ = -32;
      let maxBoundZ = 32;
      for (const p of placementsRef.current) {
        minBoundX = Math.min(minBoundX, p.x - 24);
        maxBoundX = Math.max(maxBoundX, p.x + 24);
        minBoundZ = Math.min(minBoundZ, p.z - 24);
        maxBoundZ = Math.max(maxBoundZ, p.z + 24);
      }
      const beforeX = controls.target.x;
      const beforeZ = controls.target.z;
      const clampedX = THREE.MathUtils.clamp(beforeX, minBoundX, maxBoundX);
      const clampedZ = THREE.MathUtils.clamp(beforeZ, minBoundZ, maxBoundZ);
      if (clampedX !== beforeX || clampedZ !== beforeZ || controls.target.y !== 0) {
        camera.position.x += clampedX - beforeX;
        camera.position.z += clampedZ - beforeZ;
        controls.target.set(clampedX, 0, clampedZ);
      }

      // Animate all rooms' chibi agents simultaneously
      for (const room of roomsRef.current) {
        room.agentManager.update(delta, {
          steppedRetro: !isReduced,
          reducedMotion: isReduced,
          allowWandering: !isReduced,
        });
      }

      // Animate glowing conduits & status frames
      if (!isReduced) {
        conduitsRef.current?.update(elapsedSec);
      }

      composer.render();

      // Smart LOD projected DOM badges (transform3d directly, cached writes, zero forced layout reads)
      const activeDept = activeDeptIdRef.current;
      const isOverviewZoom = activeDept === 'all' && camera.zoom < LOD_ZOOM_THRESHOLD;

      // 1. Department header badges above each room's north wall
      for (const p of placementsRef.current) {
        const el = deptBadgeNodesRef.current.get(p.dept.id);
        if (!el) continue;
        badgeWorldVec.set(p.x, 3.4, p.z - 8.6);
        const projected = projectWorldToScreen(badgeWorldVec, camera, viewW, viewH);
        applyProjectedStyle(
          el,
          projected.visible,
          'inline-flex',
          projected.x,
          projected.y,
          'translate(-50%, -50%)',
        );
      }

      // 2. Protocol micro-pills at conduit midpoints (overview only)
      const conduitsHandle = conduitsRef.current;
      if (conduitsHandle) {
        for (const anchor of conduitsHandle.midpointAnchors) {
          const el = conduitPillNodesRef.current.get(anchor.id);
          if (!el) continue;
          if (activeDept !== 'all') {
            applyProjectedStyle(el, false, 'inline-flex', 0, 0, '');
            continue;
          }
          pillWorldVec.set(anchor.x, anchor.y, anchor.z);
          const projected = projectWorldToScreen(pillWorldVec, camera, viewW, viewH);
          applyProjectedStyle(
            el,
            projected.visible,
            'inline-flex',
            projected.x,
            projected.y,
            'translate(-50%, -50%)',
          );
        }
      }

      // 3. Individual chibi nameplates with Smart LOD
      for (const room of roomsRef.current) {
        const deptId = room.deptId;
        const labels = room.agentManager.projectLabels(camera, viewW, viewH);
        for (const label of labels) {
          const el = labelNodesRef.current.get(label.workerId);
          if (!el) continue;

          const isSelected = label.workerId === selectedScopedIdRef.current;
          const isHovered = label.workerId === hoveredScopedIdRef.current;
          const inScreenBounds =
            label.visible &&
            label.x >= 12 &&
            label.x <= viewW - 12 &&
            label.y >= 12 &&
            label.y <= viewH - 12;

          let showLabel = false;
          if (inScreenBounds) {
            if (isOverviewZoom) {
              showLabel = isSelected || isHovered;
            } else if (activeDept !== 'all') {
              showLabel = deptId === activeDept || isSelected || isHovered;
            } else {
              showLabel = true;
            }
          }

          applyProjectedStyle(
            el,
            showLabel,
            'flex',
            label.x,
            label.y,
            'translate(-50%, -100%)',
          );
        }
      }
    };

    renderer.setAnimationLoop(animate);

    return () => {
      renderer.setAnimationLoop(null);
      timer.disconnect();
      timer.dispose();
      resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointerleave', handlePointerLeave);
      canvas.removeEventListener('dblclick', handleDoubleClick);
      canvas.removeEventListener('wheel', interruptTween);

      for (const room of roomsRef.current) {
        room.agentManager.dispose();
        room.officeScene.dispose();
        campusRoot.remove(room.roomGroup);
        campusRoot.remove(room.warmLight);
      }
      roomsRef.current = [];
      conduitsRef.current?.dispose();
      conduitsRef.current = null;

      controls.dispose();
      renderPass.dispose?.();
      bloomPass.dispose();
      outputPass.dispose?.();
      renderTarget.dispose();
      composer.dispose();
      gradientMap.dispose();
      renderer.dispose();
      renderer.forceContextLoss();

      if (canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
      }

      sceneRef.current = null;
      campusRootRef.current = null;
      cameraRef.current = null;
      controlsRef.current = null;
      gradientMapRef.current = null;
      domProjectionCache.clear();
    };
  }, [focusScopedWorker]);

  // Build multi-department rooms & chibi managers ONLY when structural topology changes (id:kind:language)
  useEffect(() => {
    const campusRoot = campusRootRef.current;
    const gradientMap = gradientMapRef.current;
    if (!campusRoot || !gradientMap) return;

    const hadRoomsBefore = roomsRef.current.length > 0;
    for (const room of roomsRef.current) {
      room.agentManager.dispose();
      room.officeScene.dispose();
      campusRoot.remove(room.roomGroup);
      campusRoot.remove(room.warmLight);
    }
    roomsRef.current = [];

    const currentPlacements = placementsRef.current;
    if (currentPlacements.length === 0) return;

    const nextRooms: RoomRuntime[] = [];
    for (const p of currentPlacements) {
      const roomGroup = new THREE.Group();
      roomGroup.name = `CampusRoom_${p.dept.id}`;
      roomGroup.position.set(p.x, 0, p.z);

      const isCommand = p.dept.kind === 'fleet_command';
      const officeScene = isCommand
        ? buildModernTechOfficeScene(roomGroup, gradientMap, {
            includeLights: false,
            setSceneBackground: false,
          })
        : buildServicePodScene(roomGroup, gradientMap, {
            language: p.dept.language,
            status: p.dept.status,
            includeLights: false,
            setSceneBackground: false,
          });

      const agentManager = new OfficeAgentManager(
        roomGroup,
        gradientMap,
        isCommand ? 'hq' : 'service_pod',
      );
      const roomWorkers = scopedDataRef.current.byDept.get(p.dept.id) ?? [];
      agentManager.syncWorkers(roomWorkers, !reducedMotionRef.current);

      if (
        doesScopedIdBelongToDept(
          selectedScopedIdRef.current,
          p.dept.id,
          scopedDataRef.current.metaByScopedId,
        )
      ) {
        agentManager.setSelectedWorker(selectedScopedIdRef.current);
      }
      if (
        doesScopedIdBelongToDept(
          hoveredScopedIdRef.current,
          p.dept.id,
          scopedDataRef.current.metaByScopedId,
        )
      ) {
        agentManager.setHoveredWorker(hoveredScopedIdRef.current);
      }

      const warmLight = new THREE.PointLight(0xfff7ed, 18, 30, 1.4);
      warmLight.position.set(p.x - 2, 5.5, p.z + 1);

      campusRoot.add(roomGroup, warmLight);
      nextRooms.push({
        deptId: p.dept.id,
        roomGroup,
        officeScene,
        agentManager,
        warmLight,
      });
    }

    roomsRef.current = nextRooms;
    if (activeDeptIdRef.current === 'all' && !focusTweenRef.current) {
      resetCameraToOverview(!hadRoomsBefore);
    }
  }, [roomTopologyKey, resetCameraToOverview]);

  // Refresh obsidian ground, status perimeter frames & conduits separately without tearing down rooms/chibis
  useEffect(() => {
    const campusRoot = campusRootRef.current;
    const gradientMap = gradientMapRef.current;
    if (!campusRoot || !gradientMap) return;

    if (conduitsRef.current) {
      campusRoot.remove(conduitsRef.current.root);
      conduitsRef.current.dispose();
      conduitsRef.current = null;
    }

    const currentPlacements = placementsRef.current;
    if (currentPlacements.length === 0) return;

    const conduits = buildCampusConduitsAndFloor(
      currentPlacements,
      linksRef.current,
      gradientMap,
      podSummaryByDeptIdRef.current,
    );
    campusRoot.add(conduits.root);
    conduitsRef.current = conduits;
  }, [conduitStateKey]);

  const handleZoomBy = (factor: number) => {
    const camera = cameraRef.current;
    if (!camera) return;
    focusTweenRef.current = null;
    camera.zoom = THREE.MathUtils.clamp(camera.zoom * factor, MIN_ZOOM, MAX_ZOOM);
    camera.updateProjectionMatrix();
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0d0d12]">
      <div ref={containerRef} className="h-full w-full" />

      {/* Projected HUD layer: department roof badges, protocol micro-pills & smart-LOD chibi nameplates */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {placements.map((p) => {
          const isSelected = activeDepartmentId === p.dept.id;
          const isCommand = p.dept.kind === 'fleet_command';
          const summary = deploymentPlan.podSummaryByDeptId.get(p.dept.id);
          const solidCount = summary?.solidCount ?? 0;
          const holoCount = summary?.holoCount ?? 0;
          const hasDeployed = solidCount + holoCount > 0;
          const dotClass = getConduitDotClass(
            summary?.conduitTone,
            p.dept.status,
            isCommand,
          );

          return (
            <button
              key={p.dept.id}
              type="button"
              title={p.dept.name}
              ref={(el) => {
                if (el) {
                  if (!el.dataset.projectedReady) {
                    el.dataset.projectedReady = '1';
                    el.style.display = 'none';
                  }
                  deptBadgeNodesRef.current.set(p.dept.id, el);
                } else {
                  deptBadgeNodesRef.current.delete(p.dept.id);
                }
              }}
              onClick={() => onSelectDepartment(p.dept.id)}
              style={{ left: 0, top: 0 }}
              className={cn(
                'pointer-events-auto absolute z-10 max-w-[240px] items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] font-semibold shadow-lg backdrop-blur transition-colors select-none',
                isSelected
                  ? 'border-[#f4f4f5] bg-[#181820]/95 text-[#f4f4f5] ring-2 ring-[#f4f4f5]/25'
                  : isCommand
                    ? 'border-[#3f3f46] bg-[#111115]/92 text-[#f4f4f5] hover:border-[#a1a1aa]'
                    : summary?.hasActiveConduit
                      ? 'border-[#3f3f46] bg-[#111115]/92 text-[#f4f4f5] hover:border-[#34d399]'
                      : 'border-[#27272e] bg-[#111115]/88 text-zinc-300 hover:border-[#3f3f46] hover:text-[#f4f4f5]',
              )}
            >
              <span className={cn('h-2 w-2 shrink-0 rounded-full', dotClass)} />
              {isCommand ? (
                <span className="truncate">
                  {`Security HQ · ${solidCount}/8`}
                </span>
              ) : (
                <>
                  <span className="truncate">
                    {getDepartmentDisplayLabel(p.dept)}
                  </span>
                  {hasDeployed && (
                    <span className="inline-flex shrink-0 items-center gap-1">
                      {solidCount > 0 && (
                        <span className="rounded-full bg-[#34d399]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#34d399]">
                          {solidCount}
                        </span>
                      )}
                      {holoCount > 0 && (
                        <span className="rounded-full bg-[#38bdf8]/15 px-1.5 py-0.5 text-[10px] font-semibold text-[#38bdf8]">
                          {holoCount > 1 ? `${holoCount} HOLO` : 'HOLO'}
                        </span>
                      )}
                    </span>
                  )}
                </>
              )}
            </button>
          );
        })}

        {conduitAnchors.map((anchor) => (
          <div
            key={anchor.id}
            ref={(el) => {
              if (el) {
                if (!el.dataset.projectedReady) {
                  el.dataset.projectedReady = '1';
                  el.style.display = 'none';
                }
                conduitPillNodesRef.current.set(anchor.id, el);
              } else {
                conduitPillNodesRef.current.delete(anchor.id);
              }
            }}
            style={{
              left: 0,
              top: 0,
              borderColor: `${anchor.color}66`,
              color: anchor.color,
            }}
            className="pointer-events-none absolute z-0 items-center gap-1 rounded-full border bg-[#111115]/90 px-2 py-0.5 font-mono text-[9px] font-bold tracking-wider uppercase shadow"
          >
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                anchor.active ? 'animate-pulse' : 'opacity-70',
              )}
              style={{ backgroundColor: anchor.color }}
            />
            <span>{anchor.label}</span>
          </div>
        ))}

        {scopedData.allEntries.map(({ scopedId, deptId, baseWorkerId, worker }) => {
          const meta = OFFICE_STATUS_META[worker.status];
          const isSelected = scopedId === effectiveSelectedScopedId;
          const isHovered = scopedId === effectiveHoveredScopedId;
          const isHolo = Boolean(worker.isHoloRelay);
          return (
            <button
              key={scopedId}
              type="button"
              ref={(el) => {
                if (el) {
                  if (!el.dataset.projectedReady) {
                    el.dataset.projectedReady = '1';
                    el.style.display = 'none';
                  }
                  labelNodesRef.current.set(scopedId, el);
                } else {
                  labelNodesRef.current.delete(scopedId);
                }
              }}
              onPointerEnter={() => {
                hoveredScopedIdRef.current = scopedId;
                setHoveredScopedId(scopedId);
                for (const room of roomsRef.current) {
                  const matchesDept = doesScopedIdBelongToDept(
                    scopedId,
                    room.deptId,
                    scopedDataRef.current.metaByScopedId,
                  );
                  room.agentManager.setHoveredWorker(matchesDept ? scopedId : null);
                }
                onHoverWorker(baseWorkerId);
              }}
              onPointerLeave={() => {
                if (hoveredScopedIdRef.current === scopedId) {
                  hoveredScopedIdRef.current = null;
                  setHoveredScopedId(null);
                  for (const room of roomsRef.current) {
                    room.agentManager.setHoveredWorker(null);
                  }
                  onHoverWorker(null);
                }
              }}
              onClick={() => {
                selectedScopedIdRef.current = scopedId;
                setSelectedScopedId(scopedId);
                for (const room of roomsRef.current) {
                  const matchesDept = doesScopedIdBelongToDept(
                    scopedId,
                    room.deptId,
                    scopedDataRef.current.metaByScopedId,
                  );
                  room.agentManager.setSelectedWorker(
                    matchesDept ? scopedId : null,
                  );
                }
                onSelectWorker(baseWorkerId, deptId);
                if (activeDepartmentId !== 'all' && activeDepartmentId !== deptId) {
                  suppressNextDeptFlyRef.current = true;
                  onSelectDepartment(deptId);
                }
                focusScopedWorker(scopedId);
              }}
              style={{ left: 0, top: 0 }}
              className={cn(
                'pointer-events-auto absolute items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold shadow-md transition-shadow select-none',
                isRedTeam(worker.role)
                  ? isSelected
                    ? 'z-10 border-[#fb7185] bg-[#291319] text-[#f4f4f5] ring-2 ring-[#fb7185]/35'
                    : isHovered
                      ? 'z-10 border-[#fb7185]/80 bg-[#1f1216] text-[#f4f4f5] shadow-lg'
                      : 'border-[#fb7185]/45 bg-[#111115]/92 text-[#f4f4f5]'
                  : isSelected
                    ? 'z-10 border-[#f4f4f5] bg-[#f4f4f5] text-[#09090b] ring-2 ring-[#f4f4f5]/25'
                    : isHovered
                      ? 'z-10 border-[#a1a1aa] bg-[#1c1c24] text-[#f4f4f5] shadow-lg'
                      : isHolo
                        ? 'border-[#38bdf8]/55 bg-[#111115]/88 text-[#f4f4f5]'
                        : 'border-[#27272e] bg-[#111115]/92 text-[#f4f4f5]',
              )}
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full border border-[#09090b]/70"
                style={{
                  backgroundColor:
                    worker.status === 'error'
                      ? '#fb7185'
                      : worker.status === 'waiting'
                        ? '#fbbf24'
                        : worker.status === 'completed' ||
                            worker.status === 'working'
                          ? meta.color
                          : worker.status === 'collaborating'
                            ? '#38bdf8'
                            : worker.status === 'meeting'
                              ? '#e4e4e7'
                              : '#a1a1aa',
                }}
              />
              <span className="max-w-[96px] truncate">{worker.displayName}</span>
              {isHolo && (
                <span
                  className={cn(
                    'rounded-full px-1 py-[1px] font-mono text-[8px] font-bold tracking-wider',
                    isSelected && !isRedTeam(worker.role)
                      ? 'bg-[#09090b]/15 text-[#09090b]'
                      : 'bg-[#38bdf8]/18 text-[#38bdf8]',
                  )}
                >
                  HOLO
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Bottom-left crisp camera HUD controls */}
      <div className="pointer-events-auto absolute bottom-3 left-3 z-20 flex items-center gap-1 rounded-full border border-[#27272e] bg-[#111115]/92 p-1 text-[#f4f4f5] shadow-xl backdrop-blur">
        <button
          type="button"
          onClick={() => handleZoomBy(1.18)}
          title="Zoom in"
          aria-label="Zoom in"
          className="grid h-7 w-7 place-items-center rounded-full text-[#f4f4f5] transition-colors hover:bg-[#1c1c24]"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => handleZoomBy(0.85)}
          title="Zoom out"
          aria-label="Zoom out"
          className="grid h-7 w-7 place-items-center rounded-full text-[#f4f4f5] transition-colors hover:bg-[#1c1c24]"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <span className="h-4 w-px bg-[#27272e]" />
        <button
          type="button"
          onClick={() => {
            if (activeDepartmentId !== 'all') {
              onSelectDepartment('all');
            }
            resetCameraToOverview(false);
          }}
          title="Reset isometric overview (R)"
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold text-zinc-200 transition-colors hover:bg-[#1c1c24] hover:text-[#f4f4f5]"
        >
          <RotateCcw className="h-3 w-3" />
          <span className="hidden sm:inline">Overview</span>
        </button>
      </div>
    </div>
  );
}
