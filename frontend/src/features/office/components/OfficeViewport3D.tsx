import {
  useEffect,
  useImperativeHandle,
  useRef,
  type Ref,
} from 'react';
import * as THREE from 'three';
import { Minus, Plus, RotateCcw } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { isUiMotionActive } from '@/shared/lib/uiMotionGate';
import { OfficeAgentManager } from '../scene/agentManager';
import { buildModernTechOfficeScene, createToonGradientMap } from '../scene/officeGeometry';
import { PixelRenderPipeline } from '../scene/pixelPipeline';
import { OFFICE_STATUS_META } from '../model/tokens';
import type { OfficeWorker } from '../model/types';

/** Red-team agents get a rose nameplate so attackers read apart from the defenders. */
const RED_TEAM_ROLES: ReadonlySet<string> = new Set(['Red Team Operator']);
const isRedTeam = (role: string): boolean => RED_TEAM_ROLES.has(role);

export interface OfficeViewportHandle {
  focusWorker: (workerId: string) => void;
  resetOverview: () => void;
  zoomBy?: (factor: number) => void;
}

interface OfficeViewport3DProps {
  ref?: Ref<OfficeViewportHandle>;
  workers: readonly OfficeWorker[];
  selectedWorkerId: string | null;
  hoveredWorkerId: string | null;
  reducedMotion: boolean;
  scrollPassthrough?: boolean;
  horizontalBiasRatio?: number;
  hideDefaultHud?: boolean;
  onSelectWorker: (workerId: string | null) => void;
  onHoverWorker: (workerId: string | null) => void;
}

export function OfficeViewport3D({
  ref,
  workers,
  selectedWorkerId,
  hoveredWorkerId,
  reducedMotion,
  scrollPassthrough = false,
  horizontalBiasRatio = 0,
  hideDefaultHud = false,
  onSelectWorker,
  onHoverWorker,
}: OfficeViewport3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const pipelineRef = useRef<PixelRenderPipeline | null>(null);
  const agentManagerRef = useRef<OfficeAgentManager | null>(null);
  const labelNodesRef = useRef<Map<string, HTMLButtonElement>>(new Map());
  const reducedMotionRef = useRef(reducedMotion);
  const selectedIdRef = useRef(selectedWorkerId);
  const hoveredIdRef = useRef(hoveredWorkerId);
  const onSelectRef = useRef(onSelectWorker);
  const onHoverRef = useRef(onHoverWorker);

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
      zoomBy: (factor: number) => {
        pipelineRef.current?.zoomBy(factor);
      },
    }),
    [],
  );

  // Primary Three.js scene & render loop lifecycle
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const backgroundColor = scrollPassthrough ? '#09090b' : '#0d0d12';
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(backgroundColor);
    const gradientMap = createToonGradientMap();
    const officeScene = buildModernTechOfficeScene(scene, gradientMap, {
      includeLights: true,
      setSceneBackground: false,
    });
    const pipeline = new PixelRenderPipeline({
      container,
      scene,
      backgroundColor,
      reducedMotion: reducedMotionRef.current,
      scrollPassthrough,
      horizontalBiasRatio,
    });
    const agentManager = new OfficeAgentManager(scene, gradientMap, 'hq');
    agentManager.syncWorkers(workers, !reducedMotionRef.current);
    agentManager.setSelectedWorker(selectedIdRef.current);

    pipelineRef.current = pipeline;
    agentManagerRef.current = agentManager;
    const timer = new THREE.Timer();
    timer.connect(document);

    const canvas = pipeline.renderer.domElement;
    canvas.style.cursor = 'grab';
    let downPos: { x: number; y: number } | null = null;
    let viewW = Math.max(64, container.clientWidth);
    let viewH = Math.max(64, container.clientHeight);
    const labelProjectionCache = new Map<
      HTMLElement,
      { shown: boolean; x: number; y: number }
    >();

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
      viewW = Math.max(64, Math.floor(w));
      viewH = Math.max(64, Math.floor(h));
      pipeline.resize(w, h);
    });
    resizeObserver.observe(container);

    const animate = () => {
      if (document.hidden) return;
      timer.update();
      if (isUiMotionActive() && downPos === null && !pipeline.isFocusTweenActive()) {
        return;
      }
      const delta = timer.getDelta();

      agentManager.update(delta, {
        steppedRetro: !reducedMotionRef.current,
        reducedMotion: reducedMotionRef.current,
        allowWandering: !reducedMotionRef.current,
      });

      pipeline.update(delta);
      pipeline.render();

      const labels = agentManager.projectLabels(pipeline.camera, viewW, viewH);
      for (const label of labels) {
        const el = labelNodesRef.current.get(label.workerId);
        if (!el) continue;

        if (!label.visible) {
          const prev = labelProjectionCache.get(el);
          if (prev && !prev.shown && el.style.display === 'none') continue;
          labelProjectionCache.set(el, { shown: false, x: 0, y: 0 });
          el.style.display = 'none';
        } else {
          const rx = Math.round(label.x);
          const ry = Math.round(label.y);
          const prev = labelProjectionCache.get(el);
          if (
            prev &&
            prev.shown &&
            prev.x === rx &&
            prev.y === ry &&
            el.style.display === 'flex'
          ) {
            continue;
          }
          labelProjectionCache.set(el, { shown: true, x: rx, y: ry });
          if (el.style.display !== 'flex') {
            el.style.display = 'flex';
          }
          el.style.transform = `translate3d(${rx}px, ${ry}px, 0) translate(-50%, -100%)`;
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

      agentManager.dispose();
      officeScene.dispose();
      gradientMap.dispose();
      pipeline.dispose();

      pipelineRef.current = null;
      agentManagerRef.current = null;
      labelProjectionCache.clear();
    };
    // Initial scene mount once; reactive updates go via dedicated effects above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div
      className={cn(
        'relative h-full w-full overflow-hidden',
        scrollPassthrough ? 'bg-[var(--bg-canvas)]' : 'bg-[#0d0d12]',
      )}
    >
      <div ref={containerRef} className="h-full w-full" />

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
                  if (!el.dataset.projectedReady) {
                    el.dataset.projectedReady = '1';
                    el.style.display = 'none';
                  }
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
              style={{ left: 0, top: 0 }}
              className={cn(
                'pointer-events-auto absolute items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-bold shadow-md transition-shadow select-none',
                isRedTeam(w.role)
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
                    w.status === 'error'
                      ? '#fb7185'
                      : w.status === 'waiting'
                        ? '#fbbf24'
                        : w.status === 'completed' || w.status === 'working'
                          ? meta.color
                          : w.status === 'collaborating'
                            ? '#38bdf8'
                            : w.status === 'meeting'
                              ? '#e4e4e7'
                              : '#a1a1aa',
                }}
              />
              <span className="max-w-[96px] truncate">{w.displayName}</span>
            </button>
          );
        })}
      </div>

      {/* Bottom-left crisp camera HUD controls */}
      {!hideDefaultHud && (
        <div className="pointer-events-auto absolute bottom-3 left-3 z-20 flex items-center gap-1 rounded-full border border-[#27272e] bg-[#111115]/92 p-1 text-[#f4f4f5] shadow-xl backdrop-blur">
          <button
            type="button"
            onClick={() => pipelineRef.current?.zoomBy(1.18)}
            title="Zoom in"
            aria-label="Zoom in"
            className="grid h-7 w-7 place-items-center rounded-full text-[#f4f4f5] transition-colors hover:bg-[#1c1c24]"
          >
            <Plus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => pipelineRef.current?.zoomBy(0.85)}
            title="Zoom out"
            aria-label="Zoom out"
            className="grid h-7 w-7 place-items-center rounded-full text-[#f4f4f5] transition-colors hover:bg-[#1c1c24]"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <span className="h-4 w-px bg-[#27272e]" />
          <button
            type="button"
            onClick={() => pipelineRef.current?.resetOverview(false)}
            title="Reset isometric overview (R)"
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold text-zinc-200 transition-colors hover:bg-[#1c1c24] hover:text-[#f4f4f5]"
          >
            <RotateCcw className="h-3 w-3" />
            <span className="hidden sm:inline">Overview</span>
          </button>
        </div>
      )}
    </div>
  );
}
