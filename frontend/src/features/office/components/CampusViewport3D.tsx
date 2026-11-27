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
  createToonGradientMap,
} from '../scene/officeGeometry';
import {
  buildScopedWorkersForDepartment,
  resolvePreferredScopedWorkerId,
  type ScopedWorkerEntry,
} from '../state/departmentRoster';
import type { OfficeViewportHandle } from './OfficeViewport3D';

export interface CampusViewport3DProps {
  ref?: Ref<OfficeViewportHandle>;
  departments: readonly CampusDepartment[];
  links: readonly CrossServiceLink[];
  workers: readonly OfficeWorker[];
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

export function CampusViewport3D({
  ref,
  departments,
  links,
  workers,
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
    () => departments.map((d) => `${d.id}:${d.kind}`).join('|'),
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
      ].join('::'),
    [placements, links],
  );

  const scopedData = useMemo(() => {
    const byDept = new Map<string, OfficeWorker[]>();
    const allEntries: ScopedWorkerEntry[] = [];
    const metaByScopedId = new Map<string, ScopedWorkerEntry>();

    for (const p of placements) {
      const entries = buildScopedWorkersForDepartment(p.dept, workers);
      byDept.set(
        p.dept.id,
        entries.map((e) => e.worker),
      );
      for (const entry of entries) {
        allEntries.push(entry);
        metaByScopedId.set(entry.scopedId, entry);
      }
    }

    return { byDept, allEntries, metaByScopedId };
  }, [placements, workers]);

  const effectiveSelectedScopedId = useMemo<string | null>(() => {
    if (!selectedWorkerId) return null;
    if (activeDepartmentId !== 'all') {
      const deptScoped = `${activeDepartmentId}::${selectedWorkerId}`;
      return scopedData.metaByScopedId.has(deptScoped) ? deptScoped : null;
    }
    if (selectedScopedId) {
      const meta = scopedData.metaByScopedId.get(selectedScopedId);
      if (meta && meta.baseWorkerId === selectedWorkerId) {
        return selectedScopedId;
      }
    }
    return resolvePreferredScopedWorkerId(
      selectedWorkerId,
      activeDepartmentId,
      departments,
      scopedData.metaByScopedId,
      scopedData.allEntries,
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
    if (hoveredScopedId) {
      const meta = scopedData.metaByScopedId.get(hoveredScopedId);
      if (meta && meta.baseWorkerId === hoveredWorkerId) {
        return hoveredScopedId;
      }
    }
    return resolvePreferredScopedWorkerId(
      hoveredWorkerId,
      activeDepartmentId,
      departments,
      scopedData.metaByScopedId,
      scopedData.allEntries,
    );
  }, [
    hoveredWorkerId,
    activeDepartmentId,
    hoveredScopedId,
    departments,
    scopedData,
  ]);

  const scopedDataRef = useRef(scopedData);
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
            : '#a78bfa';
      const active =
        from.dept.status === 'active' ||
        from.dept.status === 'negotiating' ||
        to.dept.status === 'active' ||
        to.dept.status === 'negotiating';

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
  }, [placements, links]);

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

  const resolvePreferredScopedId = useCallback((baseWorkerId: string): string | null => {
    return resolvePreferredScopedWorkerId(
      baseWorkerId,
      activeDeptIdRef.current,
      placementsRef.current.map((p) => p.dept),
      scopedDataRef.current.metaByScopedId,
      scopedDataRef.current.allEntries,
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
      const matchesDept =
        effectiveSelectedScopedId !== null &&
        effectiveSelectedScopedId.startsWith(`${room.deptId}::`);
      room.agentManager.setSelectedWorker(
        matchesDept ? effectiveSelectedScopedId : null,
      );
    }
  }, [selectedWorkerId, effectiveSelectedScopedId]);

  useEffect(() => {
    hoveredBaseIdRef.current = hoveredWorkerId;
    hoveredScopedIdRef.current = effectiveHoveredScopedId;

    for (const room of roomsRef.current) {
      const matchesDept =
        effectiveHoveredScopedId !== null &&
        effectiveHoveredScopedId.startsWith(`${room.deptId}::`);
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
        const scopedId = resolvePreferredScopedId(workerId);
        if (!scopedId) return;
        selectedScopedIdRef.current = scopedId;
        setSelectedScopedId(scopedId);
        for (const room of roomsRef.current) {
          const matchesDept = scopedId.startsWith(`${room.deptId}::`);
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
    [focusScopedWorker, resetCameraToOverview, resolvePreferredScopedId],
  );

  // Mount WebGLRenderer, EffectComposer, MapControls, global lighting, and render loop once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const width = Math.max(64, container.clientWidth);
    const height = Math.max(64, container.clientHeight);
    const aspect = width / height;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#070d19');
    sceneRef.current = scene;

    const campusRoot = new THREE.Group();
    campusRoot.name = 'CampusWorldRoot';
    scene.add(campusRoot);
    campusRootRef.current = campusRoot;

    const gradientMap = createToonGradientMap();
    gradientMapRef.current = gradientMap;

    // Global Campus Lighting
    const hemiLight = new THREE.HemisphereLight(0x8bb8f0, 0x152138, 1.08);
    const keyLight = new THREE.DirectionalLight(0xdbeafe, 1.35);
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
    keyLight.shadow.intensity = 0.42;

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.35);
    rimLight.position.set(-28, 22, -28);
    scene.add(hemiLight, keyLight, rimLight);

    const initialOverview = overviewCameraRef.current;
    const initialTarget = new THREE.Vector3(
      initialOverview.targetX,
      0,
      initialOverview.targetZ,
    );
    const camera = new THREE.OrthographicCamera(
      (-BASE_FRUSTUM_HEIGHT * aspect) / 2,
      (BASE_FRUSTUM_HEIGHT * aspect) / 2,
      BASE_FRUSTUM_HEIGHT / 2,
      -BASE_FRUSTUM_HEIGHT / 2,
      1,
      260,
    );
    camera.position.copy(initialTarget).add(ISO_OFFSET);
    camera.zoom = initialOverview.zoom;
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
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.cursor = 'grab';
    container.appendChild(canvas);

    const renderTarget = new THREE.WebGLRenderTarget(
      Math.floor(width * dpr),
      Math.floor(height * dpr),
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
      0.26,
      0.35,
      0.84,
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
          const matchesDept =
            hitScopedId !== null && hitScopedId.startsWith(`${room.deptId}::`);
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
              const matchesDept = hitScopedId.startsWith(`${room.deptId}::`);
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
      const safeW = Math.max(64, Math.floor(entry ? entry.contentRect.width : container.clientWidth));
      const safeH = Math.max(64, Math.floor(entry ? entry.contentRect.height : container.clientHeight));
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

      // Smart LOD projected DOM badges (transform3d directly, zero per-frame React re-renders)
      const viewW = container.clientWidth || width;
      const viewH = container.clientHeight || height;
      const activeDept = activeDeptIdRef.current;
      const isOverviewZoom = activeDept === 'all' && camera.zoom < LOD_ZOOM_THRESHOLD;

      // 1. Department header badges above each room's north wall
      for (const p of placementsRef.current) {
        const el = deptBadgeNodesRef.current.get(p.dept.id);
        if (!el) continue;
        badgeWorldVec.set(p.x, 3.4, p.z - 8.6);
        const projected = projectWorldToScreen(badgeWorldVec, camera, viewW, viewH);
        if (!projected.visible) {
          el.style.display = 'none';
        } else {
          el.style.display = 'inline-flex';
          el.style.transform = `translate3d(${Math.round(projected.x)}px, ${Math.round(projected.y)}px, 0) translate(-50%, -50%)`;
        }
      }

      // 2. Protocol micro-pills at conduit midpoints (overview only)
      const conduitsHandle = conduitsRef.current;
      if (conduitsHandle) {
        for (const anchor of conduitsHandle.midpointAnchors) {
          const el = conduitPillNodesRef.current.get(anchor.id);
          if (!el) continue;
          if (activeDept !== 'all') {
            el.style.display = 'none';
            continue;
          }
          pillWorldVec.set(anchor.x, anchor.y, anchor.z);
          const projected = projectWorldToScreen(pillWorldVec, camera, viewW, viewH);
          if (!projected.visible) {
            el.style.display = 'none';
          } else {
            el.style.display = 'inline-flex';
            el.style.transform = `translate3d(${Math.round(projected.x)}px, ${Math.round(projected.y)}px, 0) translate(-50%, -50%)`;
          }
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

          if (!showLabel) {
            el.style.display = 'none';
          } else {
            el.style.display = 'flex';
            el.style.transform = `translate3d(${Math.round(label.x)}px, ${Math.round(label.y)}px, 0) translate(-50%, -100%)`;
          }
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
    };
  }, [focusScopedWorker]);

  // Build multi-department rooms & chibi managers ONLY when structural topology changes (id:kind)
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

      const officeScene = buildModernTechOfficeScene(roomGroup, gradientMap, {
        includeLights: false,
        setSceneBackground: false,
        accentColor: p.dept.kind === 'fleet_command' ? '#fb923c' : undefined,
      });

      const agentManager = new OfficeAgentManager(roomGroup, gradientMap);
      const roomWorkers = scopedDataRef.current.byDept.get(p.dept.id) ?? [];
      agentManager.syncWorkers(roomWorkers, !reducedMotionRef.current);

      if (selectedScopedIdRef.current?.startsWith(`${p.dept.id}::`)) {
        agentManager.setSelectedWorker(selectedScopedIdRef.current);
      }
      if (hoveredScopedIdRef.current?.startsWith(`${p.dept.id}::`)) {
        agentManager.setHoveredWorker(hoveredScopedIdRef.current);
      }

      const warmLight = new THREE.PointLight(0xf6c478, 24, 24, 1.6);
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

  // Refresh blueprint ground, status perimeter frames & conduits separately without tearing down rooms/chibis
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
    <div className="relative h-full w-full overflow-hidden bg-[#070d19]">
      <div ref={containerRef} className="h-full w-full" />

      {/* Projected HUD layer: department roof badges, protocol micro-pills & smart-LOD chibi nameplates */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {placements.map((p) => {
          const isSelected = activeDepartmentId === p.dept.id;
          const isCommand = p.dept.kind === 'fleet_command';
          const dotClass =
            p.dept.status === 'negotiating'
              ? 'bg-[#fb923c] animate-pulse'
              : p.dept.status === 'active'
                ? 'bg-emerald-400'
                : isCommand
                  ? 'bg-[#fb923c]'
                  : 'bg-sky-400';

          return (
            <button
              key={p.dept.id}
              type="button"
              title={p.dept.name}
              ref={(el) => {
                if (el) {
                  deptBadgeNodesRef.current.set(p.dept.id, el);
                } else {
                  deptBadgeNodesRef.current.delete(p.dept.id);
                }
              }}
              onClick={() => onSelectDepartment(p.dept.id)}
              style={{ display: 'none', left: 0, top: 0 }}
              className={cn(
                'pointer-events-auto absolute z-10 max-w-[230px] items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] font-semibold shadow-lg backdrop-blur transition-colors select-none',
                isSelected
                  ? 'border-[#fb923c] bg-[#1c1410]/95 text-white ring-2 ring-[#fb923c]/35'
                  : isCommand
                    ? 'border-[#fb923c]/55 bg-[#121622]/92 text-zinc-100 hover:border-[#fb923c]'
                    : 'border-[#2b3f61] bg-[#0e1729]/92 text-[#edf3ff] hover:border-sky-400',
              )}
            >
              <span className={cn('h-2 w-2 shrink-0 rounded-full', dotClass)} />
              <span className="truncate">{getDepartmentDisplayLabel(p.dept)}</span>
              <span className="shrink-0 text-[10px] text-zinc-400">
                ({p.dept.workers.length})
              </span>
            </button>
          );
        })}

        {conduitAnchors.map((anchor) => (
          <div
            key={anchor.id}
            ref={(el) => {
              if (el) {
                conduitPillNodesRef.current.set(anchor.id, el);
              } else {
                conduitPillNodesRef.current.delete(anchor.id);
              }
            }}
            style={{
              display: 'none',
              left: 0,
              top: 0,
              borderColor: `${anchor.color}66`,
              color: anchor.color,
            }}
            className="pointer-events-none absolute z-0 items-center gap-1 rounded border bg-[#070d19]/90 px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wider uppercase shadow"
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
          return (
            <button
              key={scopedId}
              type="button"
              ref={(el) => {
                if (el) {
                  labelNodesRef.current.set(scopedId, el);
                } else {
                  labelNodesRef.current.delete(scopedId);
                }
              }}
              onPointerEnter={() => {
                hoveredScopedIdRef.current = scopedId;
                setHoveredScopedId(scopedId);
                for (const room of roomsRef.current) {
                  const matchesDept = scopedId.startsWith(`${room.deptId}::`);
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
                  const matchesDept = scopedId.startsWith(`${room.deptId}::`);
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
              style={{ display: 'none', left: 0, top: 0 }}
              className={cn(
                'pointer-events-auto absolute items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[10px] font-bold shadow-md transition-shadow select-none',
                isRedTeam(worker.role)
                  ? isSelected
                    ? 'z-10 border-[#f87171] bg-[#b91c1c] text-white ring-2 ring-[#f87171]/40'
                    : isHovered
                      ? 'z-10 border-[#f87171] bg-[#3b1219] text-white shadow-lg'
                      : 'border-[#7f1d1d] bg-[#2a0d12]/92 text-[#fecaca]'
                  : isSelected
                    ? 'z-10 border-[#60a5fa] bg-[#2563eb] text-white ring-2 ring-[#60a5fa]/40'
                    : isHovered
                      ? 'z-10 border-[#60a5fa] bg-[#16243d] text-white shadow-lg'
                      : 'border-[#2b3f61] bg-[#0e1729]/92 text-[#edf3ff]',
              )}
            >
              <span
                className="h-2 w-2 shrink-0 rounded-full border border-[#0a101e]/70"
                style={{
                  backgroundColor:
                    worker.status === 'error'
                      ? '#F87171'
                      : worker.status === 'waiting'
                        ? '#F4BE69'
                        : worker.status === 'completed' ||
                            worker.status === 'working'
                          ? meta.color
                          : '#60A5FA',
                }}
              />
              <span className="max-w-[96px] truncate">{worker.displayName}</span>
            </button>
          );
        })}
      </div>

      {/* Bottom-left crisp camera HUD controls */}
      <div className="pointer-events-auto absolute bottom-3 left-3 z-20 flex items-center gap-1 rounded-xl border border-[#26344c] bg-[#0e1729]/92 p-1 text-[#edf3ff] shadow-xl backdrop-blur">
        <button
          type="button"
          onClick={() => handleZoomBy(1.18)}
          title="Zoom in"
          aria-label="Zoom in"
          className="grid h-7 w-7 place-items-center rounded-lg text-[#edf3ff] hover:bg-[#1a2942]"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => handleZoomBy(0.85)}
          title="Zoom out"
          aria-label="Zoom out"
          className="grid h-7 w-7 place-items-center rounded-lg text-[#edf3ff] hover:bg-[#1a2942]"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <span className="h-4 w-px bg-[#26344c]" />
        <button
          type="button"
          onClick={() => {
            if (activeDepartmentId !== 'all') {
              onSelectDepartment('all');
            }
            resetCameraToOverview(false);
          }}
          title="Reset isometric overview (R)"
          className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-[#60a5fa] hover:bg-[#1a2942]"
        >
          <RotateCcw className="h-3 w-3" />
          <span className="hidden sm:inline">Overview</span>
        </button>
      </div>
    </div>
  );
}
