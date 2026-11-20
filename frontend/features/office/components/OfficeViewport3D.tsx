import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type DragEvent,
  type Ref,
} from 'react';
import * as THREE from 'three';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { DROP_PHYSICS_CONFIG } from '../behavior';
import { OfficeAgentManager } from '../scene/agentManager';
import { findNearestAvailableWorkstation } from '../simulation/floorPlan';
import { buildModernTechOfficeScene, createToonGradientMap } from '../scene/officeGeometry';
import { PixelRenderPipeline } from '../scene/pixelPipeline';
import { OFFICE_WORKER_DRAG_MIME } from '../state/placements';
import { OFFICE_STATUS_META } from '../model/tokens';
import type { OfficeWorker } from '../model/types';

export interface OfficeViewportHandle {
  focusWorker: (workerId: string) => void;
  resetOverview: () => void;
}

interface OfficeViewport3DProps {
  ref?: Ref<OfficeViewportHandle>;
  workers: readonly OfficeWorker[];
  selectedWorkerId: string | null;
  hoveredWorkerId: string | null;
  reducedMotion: boolean;
  draggingWorkerId: string | null;
  draggingWorkerName: string | null;
  draggingWorkerPresetIndex: number;
  occupiedDeskIds: ReadonlySet<string>;
  currentDeskByWorkerId: ReadonlyMap<string, string>;
  onSelectWorker: (workerId: string | null) => void;
  onHoverWorker: (workerId: string | null) => void;
  onDropWorkerAtDesk: (workerId: string, deskAnchorId: string) => void;
}

export function OfficeViewport3D({
  ref,
  workers,
  selectedWorkerId,
  hoveredWorkerId,
  reducedMotion,
  draggingWorkerId,
  draggingWorkerName,
  draggingWorkerPresetIndex,
  occupiedDeskIds,
  currentDeskByWorkerId,
  onSelectWorker,
  onHoverWorker,
  onDropWorkerAtDesk,
}: OfficeViewport3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pipelineRef = useRef<PixelRenderPipeline | null>(null);
  const agentManagerRef = useRef<OfficeAgentManager | null>(null);
  const dropHighlightRef = useRef<{
    group: THREE.Group;
    deskMesh: THREE.Mesh;
    seatMesh: THREE.Mesh;
    deskMat: THREE.MeshBasicMaterial;
    seatMat: THREE.MeshBasicMaterial;
  } | null>(null);
  const labelNodesRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const floorRaycasterRef = useRef<THREE.Raycaster>(new THREE.Raycaster());
  const hoverPlaneRef = useRef<THREE.Plane>(
    new THREE.Plane(new THREE.Vector3(0, 1, 0), -DROP_PHYSICS_CONFIG.hoverHeight),
  );

  const reducedMotionRef = useRef(reducedMotion);
  const selectedIdRef = useRef(selectedWorkerId);
  const hoveredIdRef = useRef(hoveredWorkerId);
  const onSelectRef = useRef(onSelectWorker);
  const onHoverRef = useRef(onHoverWorker);

  const [dropBanner, setDropBanner] = useState<{
    message: string;
    valid: boolean;
  } | null>(null);

  useEffect(() => {
    reducedMotionRef.current = reducedMotion;
    pipelineRef.current?.setReducedMotion(reducedMotion);
  }, [reducedMotion]);

  useEffect(() => {
    selectedIdRef.current = selectedWorkerId;
    agentManagerRef.current?.setSelectedWorker(selectedWorkerId);
  }, [selectedWorkerId]);

  useEffect(() => {
    hoveredIdRef.current = hoveredWorkerId;
    agentManagerRef.current?.setHoveredWorker(hoveredWorkerId);
  }, [hoveredWorkerId]);

  useEffect(() => {
    onSelectRef.current = onSelectWorker;
  }, [onSelectWorker]);

  useEffect(() => {
    onHoverRef.current = onHoverWorker;
  }, [onHoverWorker]);

  useEffect(() => {
    agentManagerRef.current?.syncWorkers(workers, !reducedMotion);
  }, [workers, reducedMotion]);

  useEffect(() => {
    if (!draggingWorkerId) {
      if (dropHighlightRef.current) {
        dropHighlightRef.current.group.visible = false;
      }
      agentManagerRef.current?.cancelDragPreview();
    }
  }, [draggingWorkerId]);

  useImperativeHandle(
    ref,
    () => ({
      focusWorker: (workerId: string) => {
        const pos = agentManagerRef.current?.getWorkerWorldPosition(workerId);
        if (pos) {
          pipelineRef.current?.focusWorldPoint(pos.x, pos.z);
        }
      },
      resetOverview: () => {
        pipelineRef.current?.resetOverview(false);
      },
    }),
    [],
  );

  // Primary Three.js scene & render loop lifecycle
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    const gradientMap = createToonGradientMap();
    const officeScene = buildModernTechOfficeScene(scene, gradientMap);
    const pipeline = new PixelRenderPipeline({
      container,
      scene,
      reducedMotion: reducedMotionRef.current,
    });
    const agentManager = new OfficeAgentManager(scene, gradientMap);
    agentManager.syncWorkers(workers, !reducedMotionRef.current);
    agentManager.setSelectedWorker(selectedIdRef.current);

    // Drag-and-drop desk highlight overlay group
    const highlightGroup = new THREE.Group();
    highlightGroup.visible = false;

    const deskHighlightGeo = new THREE.BoxGeometry(1.96, 0.04, 1.08);
    const deskHighlightMat = new THREE.MeshBasicMaterial({
      color: '#4BD4AC',
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    const deskHighlightMesh = new THREE.Mesh(deskHighlightGeo, deskHighlightMat);
    deskHighlightMesh.position.set(0, 0.045, 0);

    const seatHighlightGeo = new THREE.RingGeometry(0.42, 0.56, 8);
    const seatHighlightMat = new THREE.MeshBasicMaterial({
      color: '#60A5FA',
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const seatHighlightMesh = new THREE.Mesh(seatHighlightGeo, seatHighlightMat);
    seatHighlightMesh.rotation.x = -Math.PI / 2;
    seatHighlightMesh.position.set(0, 0.05, -1.05);

    highlightGroup.add(deskHighlightMesh, seatHighlightMesh);
    scene.add(highlightGroup);

    pipelineRef.current = pipeline;
    agentManagerRef.current = agentManager;
    dropHighlightRef.current = {
      group: highlightGroup,
      deskMesh: deskHighlightMesh,
      seatMesh: seatHighlightMesh,
      deskMat: deskHighlightMat,
      seatMat: seatHighlightMat,
    };

    const timer = new THREE.Timer();
    timer.connect(document);

    const canvas = pipeline.renderer.domElement;
    canvas.style.cursor = 'grab';
    let downPos: { x: number; y: number } | null = null;

    const computeNdc = (event: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((event.clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
        y: -((event.clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
      };
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button === 0) {
        downPos = { x: event.clientX, y: event.clientY };
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      const ndc = computeNdc(event);
      const hitId = agentManager.pickWorkerAtNdc(ndc.x, ndc.y, pipeline.camera);
      canvas.style.cursor = hitId ? 'pointer' : event.buttons !== 0 ? 'grabbing' : 'grab';
      if (hitId !== hoveredIdRef.current) {
        onHoverRef.current(hitId);
      }
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (event.button !== 0 || !downPos) {
        downPos = null;
        return;
      }
      const moveDist = Math.hypot(event.clientX - downPos.x, event.clientY - downPos.y);
      downPos = null;

      if (moveDist <= 5) {
        const ndc = computeNdc(event);
        const hitId = agentManager.pickWorkerAtNdc(ndc.x, ndc.y, pipeline.camera);
        if (hitId) {
          onSelectRef.current(hitId);
          const pos = agentManager.getWorkerWorldPosition(hitId);
          if (pos) {
            pipeline.focusWorldPoint(pos.x, pos.z);
          }
        } else {
          onSelectRef.current(null);
        }
      }
    };

    const handlePointerLeave = () => {
      canvas.style.cursor = 'grab';
      if (hoveredIdRef.current !== null) {
        onHoverRef.current(null);
      }
    };

    canvas.addEventListener('pointerdown', handlePointerDown);
    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerup', handlePointerUp);
    canvas.addEventListener('pointerleave', handlePointerLeave);

    const resizeObserver = new ResizeObserver((entries) => {
      const entry = entries[0];
      const w = entry ? entry.contentRect.width : container.clientWidth;
      const h = entry ? entry.contentRect.height : container.clientHeight;
      pipeline.resize(w, h);
    });
    resizeObserver.observe(container);

    const animate = () => {
      if (document.hidden) return;
      timer.update();
      const delta = timer.getDelta();

      agentManager.update(delta, {
        steppedRetro: !reducedMotionRef.current,
        reducedMotion: reducedMotionRef.current,
        allowWandering: !reducedMotionRef.current,
      });

      pipeline.update(delta);
      pipeline.render();

      const viewW = container.clientWidth;
      const viewH = container.clientHeight;
      const labels = agentManager.projectLabels(pipeline.camera, viewW, viewH);
      for (const label of labels) {
        const el = labelNodesRef.current.get(label.workerId);
        if (!el) continue;

        if (!label.visible) {
          el.style.display = 'none';
        } else {
          el.style.display = 'flex';
          el.style.transform = `translate3d(${Math.round(label.x)}px, ${Math.round(label.y)}px, 0) translate(-50%, -100%)`;
        }
      }
    };

    pipeline.renderer.setAnimationLoop(animate);

    return () => {
      pipeline.renderer.setAnimationLoop(null);
      timer.disconnect();
      timer.dispose();
      resizeObserver.disconnect();
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerup', handlePointerUp);
      canvas.removeEventListener('pointerleave', handlePointerLeave);

      scene.remove(highlightGroup);
      deskHighlightGeo.dispose();
      deskHighlightMat.dispose();
      seatHighlightGeo.dispose();
      seatHighlightMat.dispose();

      agentManager.dispose();
      officeScene.dispose();
      gradientMap.dispose();
      pipeline.dispose();

      pipelineRef.current = null;
      agentManagerRef.current = null;
      dropHighlightRef.current = null;
    };
    // Initial scene mount once; reactive updates go via dedicated effects above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const raycastHoverPlaneFromDragEvent = useCallback(
    (clientX: number, clientY: number): { x: number; z: number } | null => {
      const container = containerRef.current;
      const pipeline = pipelineRef.current;
      if (!container || !pipeline) return null;

      const rect = container.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((clientX - rect.left) / Math.max(1, rect.width)) * 2 - 1,
        -((clientY - rect.top) / Math.max(1, rect.height)) * 2 + 1,
      );
      floorRaycasterRef.current.setFromCamera(ndc, pipeline.camera);
      const hitPoint = new THREE.Vector3();
      const intersected = floorRaycasterRef.current.ray.intersectPlane(
        hoverPlaneRef.current,
        hitPoint,
      );
      if (!intersected) return null;
      return {
        x: THREE.MathUtils.clamp(hitPoint.x, -12, 12),
        z: THREE.MathUtils.clamp(hitPoint.z, -8.2, 8.2),
      };
    },
    [],
  );

  const handleDragOver = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      if (
        !draggingWorkerId &&
        !event.dataTransfer.types.includes(OFFICE_WORKER_DRAG_MIME)
      ) {
        return;
      }
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';

      const hoverPos = raycastHoverPlaneFromDragEvent(event.clientX, event.clientY);
      const highlight = dropHighlightRef.current;
      if (!hoverPos || !highlight) return;

      if (draggingWorkerId) {
        agentManagerRef.current?.updateDragPreview(
          draggingWorkerId,
          draggingWorkerPresetIndex,
          hoverPos.x,
          hoverPos.z,
        );
      }

      const currentDesk = draggingWorkerId
        ? currentDeskByWorkerId.get(draggingWorkerId)
        : undefined;
      const target = findNearestAvailableWorkstation(
        hoverPos.x,
        hoverPos.z,
        occupiedDeskIds,
        currentDesk,
      );

      if (!target) {
        highlight.group.visible = false;
        setDropBanner({
          message: 'All 10 workstations are currently occupied.',
          valid: false,
        });
        return;
      }

      highlight.group.visible = true;
      highlight.deskMesh.position.set(target.deskX, 0.045, target.deskZ);
      highlight.seatMesh.position.set(target.seatX, 0.05, target.seatZ);

      setDropBanner({
        message: `Release to drop ${draggingWorkerName ?? 'worker'} at ${target.deskAnchorId}`,
        valid: true,
      });
    },
    [
      currentDeskByWorkerId,
      draggingWorkerId,
      draggingWorkerName,
      draggingWorkerPresetIndex,
      occupiedDeskIds,
      raycastHoverPlaneFromDragEvent,
    ],
  );

  const handleDragLeave = useCallback((event: DragEvent<HTMLDivElement>) => {
    const nextTarget = event.relatedTarget as Node | null;
    if (nextTarget && event.currentTarget.contains(nextTarget)) {
      return;
    }
    if (dropHighlightRef.current) {
      dropHighlightRef.current.group.visible = false;
    }
    agentManagerRef.current?.cancelDragPreview();
    setDropBanner(null);
  }, []);

  const handleDrop = useCallback(
    (event: DragEvent<HTMLDivElement>) => {
      event.preventDefault();
      const highlight = dropHighlightRef.current;
      if (highlight) {
        highlight.group.visible = false;
      }
      setDropBanner(null);

      const workerId =
        event.dataTransfer.getData(OFFICE_WORKER_DRAG_MIME) || draggingWorkerId;
      if (!workerId) return;

      const hoverPos = raycastHoverPlaneFromDragEvent(event.clientX, event.clientY);
      const currentDesk = currentDeskByWorkerId.get(workerId);
      const target = hoverPos
        ? findNearestAvailableWorkstation(
            hoverPos.x,
            hoverPos.z,
            occupiedDeskIds,
            currentDesk,
          )
        : findNearestAvailableWorkstation(0, 0, occupiedDeskIds, currentDesk);

      if (target) {
        const dropX = hoverPos ? hoverPos.x : target.seatX;
        const dropZ = hoverPos ? hoverPos.z : target.seatZ;
        agentManagerRef.current?.commitDropAt(workerId, dropX, dropZ);
        onDropWorkerAtDesk(workerId, target.deskAnchorId);
      } else {
        agentManagerRef.current?.cancelDragPreview();
      }
    },
    [
      currentDeskByWorkerId,
      draggingWorkerId,
      occupiedDeskIds,
      onDropWorkerAtDesk,
      raycastHoverPlaneFromDragEvent,
    ],
  );

  const visibleDropBanner = draggingWorkerId ? dropBanner : null;

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className="relative h-full w-full overflow-hidden bg-[#0a101e]"
    >
      <div ref={containerRef} className="h-full w-full" />

      {/* Drag-and-drop placement prompt */}
      {visibleDropBanner && (
        <div
          className={cn(
            'pointer-events-none absolute top-3 left-1/2 z-30 -translate-x-1/2 rounded-lg border px-3 py-1.5 text-xs font-semibold shadow-xl backdrop-blur',
            visibleDropBanner.valid
              ? 'border-[#4bd4ac]/70 bg-[#0d2822]/92 text-[#a7f3d0]'
              : 'border-[#f87171]/70 bg-[#2c141b]/92 text-[#fecaca]',
          )}
        >
          {visibleDropBanner.message}
        </div>
      )}

      {/* Native-resolution projected crisp HTML nameplates */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden">
        {workers.map((w) => {
          const meta = OFFICE_STATUS_META[w.status];
          const isSelected = w.workerId === selectedWorkerId;
          const isHovered = w.workerId === hoveredWorkerId;
          return (
            <button
              key={w.workerId}
              type="button"
              ref={(el) => {
                if (el) {
                  labelNodesRef.current.set(w.workerId, el);
                } else {
                  labelNodesRef.current.delete(w.workerId);
                }
              }}
              onClick={() => {
                onSelectWorker(w.workerId);
                const pos = agentManagerRef.current?.getWorkerWorldPosition(w.workerId);
                if (pos) {
                  pipelineRef.current?.focusWorldPoint(pos.x, pos.z);
                }
              }}
              style={{ display: 'none', left: 0, top: 0 }}
              className={cn(
                'pointer-events-auto absolute items-center gap-1.5 rounded-md border px-1.5 py-0.5 text-[10px] font-bold shadow-md transition-shadow select-none',
                isSelected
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
                    w.status === 'error'
                      ? '#F87171'
                      : w.status === 'waiting'
                        ? '#F4BE69'
                        : w.status === 'completed' || w.status === 'working'
                          ? meta.color
                          : '#60A5FA',
                }}
              />
              <span className="max-w-[96px] truncate">{w.displayName}</span>
            </button>
          );
        })}
      </div>

      {/* Bottom-left crisp camera HUD controls */}
      <div className="pointer-events-auto absolute bottom-3 left-3 z-20 flex items-center gap-1 rounded-xl border border-[#26344c] bg-[#0e1729]/92 p-1 text-[#edf3ff] shadow-xl backdrop-blur">
        <button
          type="button"
          onClick={() => pipelineRef.current?.zoomBy(1.18)}
          title="Zoom in"
          aria-label="Zoom in"
          className="grid h-7 w-7 place-items-center rounded-lg text-[#edf3ff] hover:bg-[#1a2942]"
        >
          <Plus className="h-3.5 w-3.5" />
        </button>
        <button
          type="button"
          onClick={() => pipelineRef.current?.zoomBy(0.85)}
          title="Zoom out"
          aria-label="Zoom out"
          className="grid h-7 w-7 place-items-center rounded-lg text-[#edf3ff] hover:bg-[#1a2942]"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <span className="h-4 w-px bg-[#26344c]" />
        <button
          type="button"
          onClick={() => pipelineRef.current?.resetOverview(false)}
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
