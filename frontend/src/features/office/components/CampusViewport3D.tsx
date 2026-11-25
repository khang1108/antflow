import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import type { CrossServiceLink } from '@/shared/api/fleetGraphApi';
import { buildModernTechOfficeScene, createToonGradientMap } from '../scene/officeGeometry';

interface CampusViewport3DProps {
  departments: FleetDepartment[];
  links: CrossServiceLink[];
  onSelectDepartment: (deptId: string) => void;
}

interface DeptPlacement {
  dept: FleetDepartment;
  x: number;
  z: number;
}

interface ProjectedLabel {
  id: string;
  name: string;
  status: FleetDepartment['status'];
  workerCount: number;
  kind: FleetDepartment['kind'];
  x: number;
  y: number;
}

export function CampusViewport3D({
  departments,
  links,
  onSelectDepartment,
}: CampusViewport3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [labels, setLabels] = useState<ProjectedLabel[]>([]);
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, z: 0 });

  const placements = useMemo<DeptPlacement[]>(() => {
    const fleetCmd = departments.find((d) => d.kind === 'fleet_command');
    const repos = departments.filter((d) => d.kind === 'repo_department');
    const result: DeptPlacement[] = [];

    if (fleetCmd) {
      result.push({ dept: fleetCmd, x: 0, z: -13 });
    }
    const spacing = 27;
    repos.forEach((dept, idx) => {
      const offset = (idx - (repos.length - 1) / 2) * spacing;
      result.push({ dept, x: offset, z: 12 });
    });
    return result;
  }, [departments]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || placements.length === 0) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#09090b');

    const width = container.clientWidth || 1200;
    const height = container.clientHeight || 800;
    const aspect = width / height;
    const frustum = 30;

    const camera = new THREE.OrthographicCamera(
      -frustum * aspect,
      frustum * aspect,
      frustum,
      -frustum,
      0.1,
      300,
    );
    camera.position.set(38, 36, 38);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(width, height);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    // Lighting
    scene.add(new THREE.AmbientLight('#b4c6e7', 0.95));
    const dir = new THREE.DirectionalLight('#fff5e6', 1.15);
    dir.position.set(24, 38, 22);
    scene.add(dir);

    const gradientMap = createToonGradientMap();

    // Build each department's 3D office room on the same unified floor
    const posByDeptId = new Map<string, { x: number; z: number }>();
    for (const p of placements) {
      posByDeptId.set(p.dept.id, { x: p.x, z: p.z });
      if (p.dept.targetId) {
        posByDeptId.set(p.dept.targetId, { x: p.x, z: p.z });
      }

      const roomGroup = new THREE.Group();
      roomGroup.position.set(p.x, 0, p.z);
      buildModernTechOfficeScene(roomGroup as unknown as THREE.Scene, gradientMap);

      // Glowing department perimeter ring
      const ringColor =
        p.dept.kind === 'fleet_command' || p.dept.status === 'negotiating'
          ? '#fb923c'
          : '#38bdf8';
      const ringGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(20.6, 0.25, 16.6));
      const ringMat = new THREE.LineBasicMaterial({ color: ringColor, transparent: true, opacity: 0.75 });
      const ring = new THREE.LineSegments(ringGeo, ringMat);
      ring.position.set(0, 0.15, 0);
      roomGroup.add(ring);

      scene.add(roomGroup);
    }

    // Build glowing 3D cables + animated data pulses
    interface PulseItem {
      mesh: THREE.Mesh;
      curve: THREE.CatmullRomCurve3;
      speed: number;
      offset: number;
    }
    const pulses: PulseItem[] = [];

    const addCable = (
      from: { x: number; z: number },
      to: { x: number; z: number },
      color: string,
      speed: number,
      arcHeight: number,
    ) => {
      const midX = (from.x + to.x) / 2;
      const midZ = (from.z + to.z) / 2;
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(from.x, 0.4, from.z),
        new THREE.Vector3(midX, arcHeight, midZ),
        new THREE.Vector3(to.x, 0.4, to.z),
      ]);
      const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.14, 8, false);
      const tubeMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.7,
      });
      scene.add(new THREE.Mesh(tubeGeo, tubeMat));

      const pulseGeo = new THREE.SphereGeometry(0.35, 10, 10);
      const pulseMat = new THREE.MeshBasicMaterial({ color: '#ffffff' });
      const pulseMesh = new THREE.Mesh(pulseGeo, pulseMat);
      scene.add(pulseMesh);
      pulses.push({ mesh: pulseMesh, curve, speed, offset: Math.random() });
    };

    // 1. Command cables: Fleet Command -> each repo department
    const fleetCmdPos = posByDeptId.get('fleet-command');
    if (fleetCmdPos) {
      for (const p of placements) {
        if (p.dept.kind === 'repo_department') {
          addCable(fleetCmdPos, { x: p.x, z: p.z }, '#fb923c', 0.28, 3.2);
        }
      }
    }

    // 2. Cross-service cables: between repo departments
    for (const link of links) {
      const from = posByDeptId.get(link.producerServiceId);
      const to = posByDeptId.get(link.consumerServiceId);
      if (from && to) {
        const cableColor = link.protocol === 'kafka' ? '#34d399' : '#38bdf8';
        addCable(from, to, cableColor, 0.42, 2.2);
      }
    }

    // Pan & Zoom controls
    let isDragging = false;
    let prevX = 0;
    let prevY = 0;

    const onPointerDown = (e: PointerEvent) => {
      isDragging = true;
      prevX = e.clientX;
      prevY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging) return;
      const dx = (e.clientX - prevX) * 0.06;
      const dy = (e.clientY - prevY) * 0.06;
      prevX = e.clientX;
      prevY = e.clientY;
      panRef.current.x -= dx;
      panRef.current.z -= dy;
    };
    const onPointerUp = () => {
      isDragging = false;
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      zoomRef.current = Math.min(2.2, Math.max(0.55, zoomRef.current - e.deltaY * 0.001));
    };

    const dom = renderer.domElement;
    dom.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    dom.addEventListener('wheel', onWheel, { passive: false });

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 1200;
      const h = container.clientHeight || 800;
      const a = w / h;
      camera.left = -frustum * a;
      camera.right = frustum * a;
      camera.top = frustum;
      camera.bottom = -frustum;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    let rafId = 0;
    const clock = new THREE.Clock();
    const vec = new THREE.Vector3();

    const animate = () => {
      rafId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();

      camera.zoom = zoomRef.current;
      camera.position.set(38 + panRef.current.x, 36, 38 + panRef.current.z);
      camera.lookAt(panRef.current.x, 0, panRef.current.z);
      camera.updateProjectionMatrix();

      for (const p of pulses) {
        const progress = (t * p.speed + p.offset) % 1;
        p.curve.getPointAt(progress, p.mesh.position);
      }

      renderer.render(scene, camera);

      const w = container.clientWidth || 1200;
      const h = container.clientHeight || 800;
      const nextLabels: ProjectedLabel[] = placements.map((p) => {
        vec.set(p.x, 4.6, p.z);
        vec.project(camera);
        return {
          id: p.dept.id,
          name: p.dept.name,
          status: p.dept.status,
          workerCount: p.dept.workers.length,
          kind: p.dept.kind,
          x: (vec.x * 0.5 + 0.5) * w,
          y: (-vec.y * 0.5 + 0.5) * h,
        };
      });
      setLabels(nextLabels);
    };
    animate();

    return () => {
      cancelAnimationFrame(rafId);
      dom.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      dom.removeEventListener('wheel', onWheel);
      window.removeEventListener('resize', onResize);
      renderer.dispose();
    };
  }, [placements, links]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#09090b]">
      <div ref={containerRef} className="h-full w-full cursor-grab active:cursor-grabbing" />

      {/* Floating interactive department badges */}
      {labels.map((lbl) => {
        const dotClass =
          lbl.status === 'negotiating'
            ? 'bg-[#fb923c] animate-pulse'
            : lbl.status === 'active'
              ? 'bg-emerald-400'
              : 'bg-zinc-400';
        return (
          <button
            key={lbl.id}
            type="button"
            onClick={() => onSelectDepartment(lbl.id)}
            style={{ left: `${lbl.x}px`, top: `${lbl.y}px` }}
            className="absolute z-10 -translate-x-1/2 -translate-y-1/2 rounded-full border border-zinc-700/90 bg-[#111114]/92 px-3 py-1 font-mono text-xs font-semibold text-zinc-100 shadow-lg backdrop-blur transition-all hover:scale-105 hover:border-[#fb923c]"
          >
            <span className="inline-flex items-center gap-1.5">
              <span className={`h-2 w-2 rounded-full ${dotClass}`} />
              <span>{lbl.name}</span>
              <span className="text-[10px] text-zinc-400">({lbl.workerCount})</span>
            </span>
          </button>
        );
      })}

      {/* Bottom-left zoom controls */}
      <div className="absolute bottom-3 left-3 z-20 flex items-center gap-1 rounded-lg border border-zinc-800 bg-[#111114]/90 p-1 font-mono text-xs text-zinc-300 shadow-lg backdrop-blur">
        <button
          type="button"
          onClick={() => {
            zoomRef.current = Math.min(2.2, zoomRef.current + 0.2);
          }}
          className="rounded px-2 py-1 hover:bg-zinc-800"
        >
          +
        </button>
        <button
          type="button"
          onClick={() => {
            zoomRef.current = Math.max(0.55, zoomRef.current - 0.2);
          }}
          className="rounded px-2 py-1 hover:bg-zinc-800"
        >
          −
        </button>
        <button
          type="button"
          onClick={() => {
            zoomRef.current = 1;
            panRef.current = { x: 0, z: 0 };
          }}
          className="rounded px-2 py-1 text-[#fb923c] hover:bg-zinc-800"
        >
          Overview
        </button>
      </div>
    </div>
  );
}
