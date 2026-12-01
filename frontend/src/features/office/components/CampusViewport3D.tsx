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
import { Minus, Plus, RotateCcw, Sparkles } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { isUiMotionActive } from '@/shared/lib/uiMotionGate';
import {
  computeStageRoomFocusTarget,
  computeWorkflowCampusOverviewCamera,
} from '../layout/campusGrid';
import { OFFICE_STATUS_META, STAGE_ROOM_META } from '../model/tokens';
import type { OfficeWorker, StageRoomId } from '../model/types';
import { OfficeAgentManager } from '../scene/agentManager';
import {
  buildWorkflowCampusScene,
  type RoomVisualStatus,
  type WorkflowCampusSceneHandle,
} from '../scene/buildWorkflowCampusScene';
import { createToonGradientMap } from '../scene/officeGeometry';
import {
  CAMPUS_MAX_X,
  CAMPUS_MAX_Z,
  CAMPUS_MIN_X,
  CAMPUS_MIN_Z,
  CAMPUS_ROOMS,
  findCampusRoomAt,
} from '../simulation/campusLayout';
import type { ConduitTone, WorkflowStagePlan } from '../state/departmentRoster';
import type { OfficeViewportHandle } from './OfficeViewport3D';

export interface CampusViewport3DProps {
  ref?: Ref<OfficeViewportHandle>;
  workers: readonly OfficeWorker[];
  stagePlan: WorkflowStagePlan;
  activeRoomId: 'all' | StageRoomId;
  selectedWorkerId: string | null;
  hoveredWorkerId: string | null;
  reducedMotion: boolean;
  onSelectRoom: (roomId: 'all' | StageRoomId) => void;
  onSelectWorker: (workerId: string | null) => void;
  onHoverWorker: (workerId: string | null) => void;
}

interface FocusTween {
  targetPos: THREE.Vector3;
  targetZoom: number;
}

const BASE_FRUSTUM_HEIGHT = 48;
const ISO_OFFSET = new THREE.Vector3(46, 40, 46);
const FOCUS_WORKER_ZOOM = 2.05;
const MIN_ZOOM = 0.36;
const MAX_ZOOM = 2.8;
const LOD_ZOOM_THRESHOLD = 1.15;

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

function getToneDotClass(tone: ConduitTone, active: boolean, isLounge: boolean): string {
  if (!active) return isLounge ? 'bg-amber-300/75' : 'bg-zinc-600';
  switch (tone) {
    case 'rose':
      return 'bg-[#fb7185]';
    case 'amber':
      return 'bg-[#fbbf24] animate-pulse';
    case 'sky':
      return 'bg-[#38bdf8]';
    case 'emerald':
      return 'bg-[#34d399]';
    default:
      return 'bg-zinc-400';
  }
}

export function CampusViewport3D({
  ref,
  workers,
  stagePlan,
  activeRoomId,
  selectedWorkerId,
  hoveredWorkerId,
  reducedMotion,
  onSelectRoom,
  onSelectWorker,
  onHoverWorker,
}: CampusViewport3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);

  const labelNodesRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const roomBadgeNodesRef = useRef<Map<StageRoomId, HTMLButtonElement>>(new Map());

  const cameraRef = useRef<THREE.OrthographicCamera | null>(null);
  const controlsRef = useRef<MapControls | null>(null);
  const agentManagerRef = useRef<OfficeAgentManager | null>(null);
  const campusSceneRef = useRef<WorkflowCampusSceneHandle | null>(null);
  const focusTweenRef = useRef<FocusTween | null>(null);

  const reducedMotionRef = useRef(reducedMotion);
  const [bloomEnabled, setBloomEnabled] = useState(false);
  const bloomEnabledRef = useRef(false);
  const activeRoomIdRef = useRef(activeRoomId);
  const selectedIdRef = useRef(selectedWorkerId);
  const hoveredIdRef = useRef(hoveredWorkerId);
  const onSelectRoomRef = useRef(onSelectRoom);
  const onSelectWorkerRef = useRef(onSelectWorker);
  const onHoverWorkerRef = useRef(onHoverWorker);

  const roomVisualStatuses = useMemo<ReadonlyMap<StageRoomId, RoomVisualStatus>>(() => {
    const map = new Map<StageRoomId, RoomVisualStatus>();
    for (const [roomId, summary] of stagePlan.summaryByRoomId) {
      map.set(roomId, {
        active: summary.active || (roomId === 'lounge' && summary.workerCount > 0),
        tone: summary.tone,
      });
    }
    return map;
  }, [stagePlan]);
  const roomVisualStatusesRef = useRef(roomVisualStatuses);

  const applyCameraTarget = useCallback(
    (targetX: number, targetZ: number, targetZoom: number, instant = false) => {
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

    const overview = computeWorkflowCampusOverviewCamera();
    const target = new THREE.Vector3(overview.targetX, 0, overview.targetZ);

    if (instant || reducedMotionRef.current) {
      controls.target.copy(target);
      camera.position.copy(target).add(ISO_OFFSET);
      camera.zoom = overview.zoom;
      camera.updateProjectionMatrix();
      focusTweenRef.current = null;
      return;
    }

    focusTweenRef.current = {
      targetPos: target,
      targetZoom: overview.zoom,
    };
  }, []);

  const focusWorkerById = useCallback(
    (workerId: string) => {
      const pos = agentManagerRef.current?.getWorkerWorldPosition(workerId);
      if (pos) {
        applyCameraTarget(pos.x, pos.z, FOCUS_WORKER_ZOOM, false);
        return true;
      }
      return false;
    },
    [applyCameraTarget],
  );

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
  }, [reducedMotion]);

  useEffect(() => {
    bloomEnabledRef.current = bloomEnabled;
  }, [bloomEnabled]);

  useEffect(() => {
    onSelectRoomRef.current = onSelectRoom;
  }, [onSelectRoom]);

  useEffect(() => {
    onSelectWorkerRef.current = onSelectWorker;
  }, [onSelectWorker]);

  useEffect(() => {
    onHoverWorkerRef.current = onHoverWorker;
  }, [onHoverWorker]);

  useEffect(() => {
    roomVisualStatusesRef.current = roomVisualStatuses;
  }, [roomVisualStatuses]);

  useEffect(() => {
    activeRoomIdRef.current = activeRoomId;
    if (!cameraRef.current || !controlsRef.current) return;
    if (activeRoomId === 'all') {
      resetCameraToOverview(false);
    } else {
      const target = computeStageRoomFocusTarget(activeRoomId);
      applyCameraTarget(target.targetX, target.targetZ, target.zoom, false);
    }
  }, [activeRoomId, applyCameraTarget, resetCameraToOverview]);

  useEffect(() => {
    selectedIdRef.current = selectedWorkerId;
    agentManagerRef.current?.setSelectedWorker(selectedWorkerId);
  }, [selectedWorkerId]);

  useEffect(() => {
    hoveredIdRef.current = hoveredWorkerId;
    agentManagerRef.current?.setHoveredWorker(hoveredWorkerId);
  }, [hoveredWorkerId]);

  useEffect(() => {
    agentManagerRef.current?.syncWorkers(workers, !reducedMotion);
  }, [workers, reducedMotion]);

  useImperativeHandle(
    ref,
    () => ({
      focusWorker: (workerId: string) => {
        focusWorkerById(workerId);
      },
      resetOverview: () => {
        if (activeRoomIdRef.current !== 'all') {
          onSelectRoomRef.current('all');
        }
        resetCameraToOverview(false);
      },
    }),
    [focusWorkerById, resetCameraToOverview],
  );

  // Mount WebGLRenderer, EffectComposer, MapControls, 9-Building Workflow Campus, and unified AgentManager once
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
    const gradientMap = createToonGradientMap();

    const campusScene = buildWorkflowCampusScene(scene, gradientMap);
    campusSceneRef.current = campusScene;

    const agentManager = new OfficeAgentManager(scene, gradientMap, 'campus');
    agentManager.syncWorkers(workers, !reducedMotionRef.current);
    agentManager.setSelectedWorker(selectedIdRef.current);
    agentManagerRef.current = agentManager;

    const overview = computeWorkflowCampusOverviewCamera();
    const initialTarget =
      activeRoomIdRef.current !== 'all'
        ? computeStageRoomFocusTarget(activeRoomIdRef.current)
        : overview;
    const targetVec = new THREE.Vector3(initialTarget.targetX, 0, initialTarget.targetZ);

    const camera = new THREE.OrthographicCamera(
      (-BASE_FRUSTUM_HEIGHT * aspect) / 2,
      (BASE_FRUSTUM_HEIGHT * aspect) / 2,
      BASE_FRUSTUM_HEIGHT / 2,
      -BASE_FRUSTUM_HEIGHT / 2,
      1,
      260,
    );
    camera.position.copy(targetVec).add(ISO_OFFSET);
    camera.zoom = initialTarget.zoom;
    camera.lookAt(targetVec);
    camera.updateProjectionMatrix();
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
      alpha: false,
    });
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(dpr);
    renderer.setSize(width, height, false);
    renderer.setClearColor('#0d0d12', 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.toneMappingExposure = 1.0;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    void renderer.compileAsync(scene, camera).catch(() => undefined);

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.style.cursor = 'grab';
    container.appendChild(canvas);

    let bloomPipeline: {
      renderTarget: THREE.WebGLRenderTarget;
      composer: EffectComposer;
      renderPass: RenderPass;
      bloomPass: UnrealBloomPass;
      outputPass: OutputPass;
    } | null = null;

    const ensureBloomPipeline = (w: number, h: number) => {
      if (bloomPipeline) return bloomPipeline;
      const halfW = Math.max(64, Math.floor(w * 0.5));
      const halfH = Math.max(64, Math.floor(h * 0.5));
      const renderTarget = new THREE.WebGLRenderTarget(
        Math.max(64, Math.floor(w * dpr)),
        Math.max(64, Math.floor(h * dpr)),
        {
          samples: 2,
          type: THREE.HalfFloatType,
        },
      );
      const composer = new EffectComposer(renderer, renderTarget);
      composer.setPixelRatio(dpr);
      composer.setSize(w, h);
      const renderPass = new RenderPass(scene, camera);
      const bloomPass = new UnrealBloomPass(
        new THREE.Vector2(halfW, halfH),
        0.14,
        0.32,
        0.96,
      );
      const outputPass = new OutputPass();
      composer.addPass(renderPass);
      composer.addPass(bloomPass);
      composer.addPass(outputPass);
      bloomPipeline = { renderTarget, composer, renderPass, bloomPass, outputPass };
      return bloomPipeline;
    };

    const disposeBloomPipeline = () => {
      if (!bloomPipeline) return;
      bloomPipeline.renderPass.dispose?.();
      bloomPipeline.bloomPass.dispose();
      bloomPipeline.outputPass.dispose?.();
      bloomPipeline.renderTarget.dispose();
      bloomPipeline.composer.dispose();
      bloomPipeline = null;
    };

    const controls = new MapControls(camera, canvas);
    controls.target.copy(targetVec);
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
    const tweenOffsetVec = new THREE.Vector3();

    let downPos: { x: number; y: number } | null = null;
    let cachedRect = canvas.getBoundingClientRect();
    let lastPickMs = 0;

    const refreshCanvasRect = () => {
      cachedRect = canvas.getBoundingClientRect();
    };

    const computeNdc = (event: PointerEvent) => ({
      x: ((event.clientX - cachedRect.left) / Math.max(1, cachedRect.width)) * 2 - 1,
      y: -((event.clientY - cachedRect.top) / Math.max(1, cachedRect.height)) * 2 + 1,
    });

    const interruptTween = () => {
      focusTweenRef.current = null;
    };

    const handlePointerDown = (event: PointerEvent) => {
      interruptTween();
      refreshCanvasRect();
      if (event.button === 0) {
        downPos = { x: event.clientX, y: event.clientY };
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (downPos !== null || event.buttons !== 0) {
        canvas.style.cursor = 'grabbing';
        return;
      }
      const now = performance.now();
      if (now - lastPickMs < 28) return;
      lastPickMs = now;

      const ndc = computeNdc(event);
      const hitId = agentManager.pickWorkerAtNdc(ndc.x, ndc.y, camera);
      canvas.style.cursor = hitId ? 'pointer' : 'grab';

      if (hitId !== hoveredIdRef.current) {
        onHoverWorkerRef.current(hitId);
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
        const hitId = agentManager.pickWorkerAtNdc(ndc.x, ndc.y, camera);
        if (hitId) {
          onSelectWorkerRef.current(hitId);
          focusWorkerById(hitId);
        } else {
          onSelectWorkerRef.current(null);
        }
      }
    };

    const handlePointerLeave = () => {
      canvas.style.cursor = 'grab';
      if (hoveredIdRef.current !== null) {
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
        const room = findCampusRoomAt(planeHitVec.x, planeHitVec.z);
        if (room) {
          onSelectRoomRef.current(room.id);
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

      const nextDpr = Math.min(window.devicePixelRatio || 1, 1.5);
      renderer.setPixelRatio(nextDpr);
      renderer.setSize(safeW, safeH, false);
      if (bloomPipeline) {
        bloomPipeline.composer.setPixelRatio(nextDpr);
        bloomPipeline.composer.setSize(safeW, safeH);
        bloomPipeline.bloomPass.setSize(
          Math.max(64, Math.floor(safeW * 0.5)),
          Math.max(64, Math.floor(safeH * 0.5)),
        );
      }
      refreshCanvasRect();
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

      const tween = focusTweenRef.current;
      if (tween) {
        const alpha = Math.min(1, delta * 7.0);
        tweenOffsetVec.copy(camera.position).sub(controls.target);
        controls.target.lerp(tween.targetPos, alpha);
        camera.position.copy(controls.target).add(tweenOffsetVec);
        camera.zoom = THREE.MathUtils.lerp(camera.zoom, tween.targetZoom, alpha);
        camera.updateProjectionMatrix();

        if (
          controls.target.distanceTo(tween.targetPos) < 0.04 &&
          Math.abs(camera.zoom - tween.targetZoom) < 0.015
        ) {
          controls.target.copy(tween.targetPos);
          camera.position.copy(tween.targetPos).add(tweenOffsetVec);
          camera.zoom = tween.targetZoom;
          camera.updateProjectionMatrix();
          focusTweenRef.current = null;
        }
      }

      controls.update(delta);

      const beforeX = controls.target.x;
      const beforeZ = controls.target.z;
      const clampedX = THREE.MathUtils.clamp(beforeX, CAMPUS_MIN_X - 4, CAMPUS_MAX_X + 4);
      const clampedZ = THREE.MathUtils.clamp(beforeZ, CAMPUS_MIN_Z - 4, CAMPUS_MAX_Z + 4);
      if (clampedX !== beforeX || clampedZ !== beforeZ || controls.target.y !== 0) {
        camera.position.x += clampedX - beforeX;
        camera.position.z += clampedZ - beforeZ;
        controls.target.set(clampedX, 0, clampedZ);
      }

      agentManager.update(delta, {
        steppedRetro: !isReduced,
        reducedMotion: isReduced,
        allowWandering: !isReduced,
      });

      campusScene.update(elapsedSec, roomVisualStatusesRef.current, isReduced);

      if (bloomEnabledRef.current) {
        ensureBloomPipeline(viewW, viewH).composer.render();
      } else {
        if (bloomPipeline) {
          disposeBloomPipeline();
        }
        renderer.render(scene, camera);
      }

      const activeRoom = activeRoomIdRef.current;
      const isOverviewZoom = activeRoom === 'all' && camera.zoom < LOD_ZOOM_THRESHOLD;

      // 1. Roof badges above each of the 9 stage buildings
      for (const room of CAMPUS_ROOMS) {
        const el = roomBadgeNodesRef.current.get(room.id);
        if (!el) continue;
        badgeWorldVec.set(room.centerX, 3.6, room.centerZ - room.depth / 2 + 0.3);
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

      // 2. Chibi nameplates with Smart LOD
      const labels = agentManager.projectLabels(camera, viewW, viewH);
      for (const label of labels) {
        const el = labelNodesRef.current.get(label.workerId);
        if (!el) continue;

        const isSelected = label.workerId === selectedIdRef.current;
        const isHovered = label.workerId === hoveredIdRef.current;
        const inScreenBounds =
          label.visible &&
          label.x >= 12 &&
          label.x <= viewW - 12 &&
          label.y >= 12 &&
          label.y <= viewH - 12;

        const showLabel =
          inScreenBounds && (!isOverviewZoom || isSelected || isHovered);

        applyProjectedStyle(
          el,
          showLabel,
          'flex',
          label.x,
          label.y,
          'translate(-50%, -100%)',
        );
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

      agentManager.dispose();
      campusScene.dispose();
      controls.dispose();
      disposeBloomPipeline();
      gradientMap.dispose();
      renderer.dispose();
      renderer.forceContextLoss();

      if (canvas.parentNode) {
        canvas.parentNode.removeChild(canvas);
      }

      cameraRef.current = null;
      controlsRef.current = null;
      agentManagerRef.current = null;
      campusSceneRef.current = null;
      domProjectionCache.clear();
    };
    // Initial scene mount once; reactive updates go via dedicated effects above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusWorkerById]);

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

      {/* Projected HUD layer: 9 Stage Building roof badges & Smart-LOD Chibi nameplates */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {CAMPUS_ROOMS.map((room) => {
          const meta = STAGE_ROOM_META[room.id];
          const summary = stagePlan.summaryByRoomId.get(room.id);
          const count = summary?.workerCount ?? 0;
          const active = summary?.active ?? false;
          const isSelected = activeRoomId === room.id;
          const dotClass = getToneDotClass(
            summary?.tone ?? 'idle',
            active,
            room.id === 'lounge',
          );

          return (
            <button
              key={room.id}
              type="button"
              title={`${meta.label} — ${meta.subtitle}`}
              ref={(el) => {
                if (el) {
                  if (!el.dataset.projectedReady) {
                    el.dataset.projectedReady = '1';
                    el.style.display = 'none';
                  }
                  roomBadgeNodesRef.current.set(room.id, el);
                } else {
                  roomBadgeNodesRef.current.delete(room.id);
                }
              }}
              onClick={() => onSelectRoom(room.id)}
              style={{ left: 0, top: 0 }}
              className={cn(
                'pointer-events-auto absolute z-10 max-w-[220px] items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[11px] font-semibold shadow-lg backdrop-blur transition-colors select-none',
                isSelected
                  ? 'border-[#f4f4f5] bg-[#181820]/95 text-[#f4f4f5] ring-2 ring-[#f4f4f5]/25'
                  : active
                    ? 'border-[var(--border-strong)] bg-[#111115]/94 text-[#f4f4f5] hover:border-[#34d399]'
                    : 'border-[#27272e] bg-[#111115]/88 text-zinc-300 hover:border-[var(--border-strong)] hover:text-[#f4f4f5]',
              )}
            >
              <span className={cn('h-2 w-2 shrink-0 rounded-full', dotClass)} />
              <span className="truncate">{meta.shortLabel}</span>
              {count > 0 && (
                <span className="rounded-full bg-[#22222b] px-1.5 py-px text-[11px] font-semibold text-zinc-200 tabular-nums">
                  {count}
                </span>
              )}
            </button>
          );
        })}

        {stagePlan.workers.map((worker) => {
          const meta = OFFICE_STATUS_META[worker.status];
          const isSelected = worker.workerId === selectedWorkerId;
          const isHovered = worker.workerId === hoveredWorkerId;
          const showTargetTag = Boolean(
            worker.assignedTargetId && worker.stageRoom !== 'lounge',
          );

          return (
            <button
              key={worker.workerId}
              type="button"
              ref={(el) => {
                if (el) {
                  if (!el.dataset.projectedReady) {
                    el.dataset.projectedReady = '1';
                    el.style.display = 'none';
                  }
                  labelNodesRef.current.set(worker.workerId, el);
                } else {
                  labelNodesRef.current.delete(worker.workerId);
                }
              }}
              onPointerEnter={() => onHoverWorker(worker.workerId)}
              onPointerLeave={() => {
                if (hoveredIdRef.current === worker.workerId) {
                  onHoverWorker(null);
                }
              }}
              onClick={() => {
                onSelectWorker(worker.workerId);
                focusWorkerById(worker.workerId);
              }}
              style={{ left: 0, top: 0 }}
              className={cn(
                'pointer-events-auto absolute items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-bold shadow-md transition-shadow select-none',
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
                        : worker.status === 'completed' || worker.status === 'working'
                          ? meta.color
                          : worker.status === 'collaborating'
                            ? '#38bdf8'
                            : worker.status === 'meeting'
                              ? '#e4e4e7'
                              : '#a1a1aa',
                }}
              />
              <span className="max-w-[96px] truncate">{worker.displayName}</span>
              {showTargetTag && (
                <span
                  className={cn(
                    'max-w-[74px] truncate rounded-full px-1 py-[1px] font-mono text-[11px] font-semibold',
                    isSelected && !isRedTeam(worker.role)
                      ? 'bg-[var(--bg-canvas)]/15 text-[#09090b]'
                      : 'bg-emerald-400/15 text-emerald-300',
                  )}
                >
                  {worker.assignedTargetId}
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
            if (activeRoomId !== 'all') {
              onSelectRoom('all');
            }
            resetCameraToOverview(false);
          }}
          title="Reset campus overview (R)"
          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold text-zinc-200 transition-colors hover:bg-[#1c1c24] hover:text-[#f4f4f5]"
        >
          <RotateCcw className="h-3 w-3" />
          <span className="hidden sm:inline">Overview</span>
        </button>
        <span className="h-4 w-px bg-[#27272e]" />
        <button
          type="button"
          onClick={() => setBloomEnabled((prev) => !prev)}
          aria-pressed={bloomEnabled}
          title={bloomEnabled ? 'Disable Bloom FX' : 'Enable Bloom FX'}
          className={cn(
            'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors',
            bloomEnabled
              ? 'bg-[#f4f4f5] text-[#09090b]'
              : 'text-zinc-300 hover:bg-[#1c1c24] hover:text-[#f4f4f5]',
          )}
        >
          <Sparkles className="h-3 w-3" />
          <span>FX</span>
        </button>
      </div>
    </div>
  );
}
