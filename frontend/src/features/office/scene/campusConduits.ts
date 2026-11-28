import * as THREE from 'three';
import type { FleetDepartment } from '@/shared/api/fleetCoordinationApi';
import type { CrossServiceLink } from '@/shared/api/fleetGraphApi';
import { FLOOR_DEPTH, FLOOR_WIDTH } from '../simulation/floorPlan';
import type { CampusPodSummary, ConduitTone } from '../state/departmentRoster';

export interface CampusIslandPlacement {
  dept: FleetDepartment;
  x: number;
  z: number;
}

export interface ConduitMidpointAnchor {
  id: string;
  label: string;
  color: string;
  x: number;
  y: number;
  z: number;
  active: boolean;
}

export interface CampusConduitsHandle {
  root: THREE.Group;
  midpointAnchors: ConduitMidpointAnchor[];
  update: (elapsedSec: number) => void;
  dispose: () => void;
}

const GROUND_WIDTH = 190;
const GROUND_DEPTH = 150;
const GROUND_Y = -0.68;

const PEDESTAL_WIDTH = 27.6;
const PEDESTAL_HEIGHT = 0.28;
const PEDESTAL_DEPTH = 19.6;
const PEDESTAL_Y = -0.52;
const PEDESTAL_CHAMFER = 0.78;

const FRAME_OUTER_W = 27.9;
const FRAME_OUTER_D = 19.9;
const FRAME_INNER_W = 27.66;
const FRAME_INNER_D = 19.66;
const FRAME_HEIGHT = 0.06;
const FRAME_Y = -0.35;

const PYLON_OFFSET_Z = 9.85;
const COMMAND_PORT_OFFSET_X = -2.2;
const SERVICE_PORT_OFFSET_X = 2.2;

const SUBFLOOR_Y = -0.61;
const SUBFLOOR_RADIUS = 0.075;
const TRENCH_Y = -0.648;
const TRENCH_RADIUS = 0.17;

const OVERHEAD_PORT_Y = 0.72;
const OVERHEAD_ARC_HEIGHT = 3.4;
const OVERHEAD_RADIUS = 0.04;

const CORRIDOR_Z_MIN = -3.5;
const CORRIDOR_Z_MAX = -0.5;

const COLOR_AMBER = '#fbbf24';
const COLOR_EMERALD = '#34d399';
const COLOR_ROSE = '#fb7185';
const COLOR_SKY = '#38bdf8';
const COLOR_PLATINUM = '#e4e4e7';
const COLOR_GUNMETAL = '#525466';
const COLOR_PYLON_RESTING = '#3f4152';
const COLOR_SUBFLOOR_RESTING = '#4a4c5e';

const COMET_VERTEX_SHADER = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;

  void main() {
    vUv = uv;
    vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
    vViewNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPosition.xyz);
    gl_Position = projectionMatrix * mvPosition;
  }
`;

const COMET_FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  uniform float uSpeed;
  uniform float uRepeats;
  uniform float uIntensity;

  varying vec2 vUv;
  varying vec3 vViewNormal;
  varying vec3 vViewDir;

  void main() {
    float facing = clamp(abs(dot(normalize(vViewNormal), normalize(vViewDir))), 0.0, 1.0);
    float tubeSoftness = smoothstep(0.06, 0.85, facing);
    float uvWrapSoftness = 0.85 + 0.15 * sin(vUv.y * 6.2831853);
    float radialCore = mix(0.42, 1.0, tubeSoftness) * uvWrapSoftness;

    float phase = fract(vUv.x * uRepeats - uTime * uSpeed);
    float tail = pow(phase, 5.0);
    float head = smoothstep(0.87, 0.985, phase) * (1.0 - smoothstep(0.985, 1.0, phase));

    float baseFiber = 0.34 * radialCore;
    float pulseEnergy = (tail * 0.95 + head * 1.45) * tubeSoftness;

    vec3 coreColor = uColor * (baseFiber + pulseEnergy * 0.88) * uIntensity;
    vec3 hotTip = mix(uColor, vec3(1.0), 0.65) * head * 0.9 * uIntensity * tubeSoftness;
    vec3 finalColor = coreColor + hotTip;

    float endFade = smoothstep(0.0, 0.025, vUv.x) * smoothstep(1.0, 0.975, vUv.x);
    float alpha = clamp((0.52 + pulseEnergy * 0.48) * radialCore * endFade, 0.0, 1.0);

    gl_FragColor = vec4(finalColor, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

function resolveConduitToneColor(tone: ConduitTone | undefined): string {
  switch (tone) {
    case 'rose':
      return COLOR_ROSE;
    case 'amber':
      return COLOR_AMBER;
    case 'emerald':
      return COLOR_EMERALD;
    case 'sky':
      return COLOR_SKY;
    default:
      return COLOR_AMBER;
  }
}

function resolveDepartmentStatusColor(
  dept: FleetDepartment,
  summary: CampusPodSummary | undefined,
): { color: string; active: boolean } {
  if (summary) {
    if (!summary.hasActiveConduit) {
      return { color: COLOR_GUNMETAL, active: false };
    }
    return {
      color: resolveConduitToneColor(summary.conduitTone),
      active: true,
    };
  }

  if (dept.status === 'negotiating') {
    return { color: COLOR_AMBER, active: true };
  }
  if (dept.status === 'active') {
    return { color: COLOR_EMERALD, active: true };
  }
  return { color: COLOR_GUNMETAL, active: false };
}

function resolveProtocolColor(protocol: CrossServiceLink['protocol']): string {
  if (protocol === 'http') return COLOR_SKY;
  if (protocol === 'kafka') return COLOR_EMERALD;
  return COLOR_PLATINUM;
}

function isDepartmentActive(dept: FleetDepartment): boolean {
  return dept.status === 'active' || dept.status === 'negotiating';
}

function createTechGridTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Titanium-Zinc studio floor canvas base
    ctx.fillStyle = '#121218';
    ctx.fillRect(0, 0, size, size);

    // Crisp architectural primary & sub-grid lines
    ctx.fillStyle = '#22232e';
    ctx.fillRect(0, 0, size, 2);
    ctx.fillRect(0, 0, 2, size);
    ctx.fillRect(0, size / 2, size, 1);
    ctx.fillRect(size / 2, 0, 1, size);

    // Micro-crosshairs at tile origin and center
    ctx.fillStyle = '#343646';
    const drawCrosshair = (cx: number, cy: number) => {
      ctx.fillRect((cx - 3 + size) % size, cy, 7, 1);
      ctx.fillRect(cx, (cy - 3 + size) % size, 1, 7);
    };
    drawCrosshair(1, 1);
    drawCrosshair(size / 2, size / 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(GROUND_WIDTH / 4, GROUND_DEPTH / 4);
  tex.needsUpdate = true;
  return tex;
}

function createChamferedRectPath(
  halfW: number,
  halfD: number,
  chamfer: number,
): THREE.Path {
  const c = Math.min(chamfer, halfW * 0.4, halfD * 0.4);
  const path = new THREE.Path();
  path.moveTo(-halfW + c, -halfD);
  path.lineTo(halfW - c, -halfD);
  path.lineTo(halfW, -halfD + c);
  path.lineTo(halfW, halfD - c);
  path.lineTo(halfW - c, halfD);
  path.lineTo(-halfW + c, halfD);
  path.lineTo(-halfW, halfD - c);
  path.lineTo(-halfW, -halfD + c);
  path.closePath();
  return path;
}

function createChamferedSlabGeometry(
  width: number,
  height: number,
  depth: number,
  chamfer: number,
): THREE.ExtrudeGeometry {
  const halfW = width / 2;
  const halfD = depth / 2;
  const c = Math.min(chamfer, halfW * 0.4, halfD * 0.4);

  const shape = new THREE.Shape();
  shape.moveTo(-halfW + c, -halfD);
  shape.lineTo(halfW - c, -halfD);
  shape.lineTo(halfW, -halfD + c);
  shape.lineTo(halfW, halfD - c);
  shape.lineTo(halfW - c, halfD);
  shape.lineTo(-halfW + c, halfD);
  shape.lineTo(-halfW, halfD - c);
  shape.lineTo(-halfW, -halfD + c);
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    steps: 1,
    bevelEnabled: false,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -height / 2, 0);
  geo.computeVertexNormals();
  return geo;
}

function createChamferedRingGeometry(
  outerW: number,
  outerD: number,
  innerW: number,
  innerD: number,
  height: number,
  outerChamfer: number,
  innerChamfer: number,
): THREE.ExtrudeGeometry {
  const halfW = outerW / 2;
  const halfD = outerD / 2;
  const c = Math.min(outerChamfer, halfW * 0.4, halfD * 0.4);

  const shape = new THREE.Shape();
  shape.moveTo(-halfW + c, -halfD);
  shape.lineTo(halfW - c, -halfD);
  shape.lineTo(halfW, -halfD + c);
  shape.lineTo(halfW, halfD - c);
  shape.lineTo(halfW - c, halfD);
  shape.lineTo(-halfW + c, halfD);
  shape.lineTo(-halfW, halfD - c);
  shape.lineTo(-halfW, -halfD + c);
  shape.closePath();

  const hole = createChamferedRectPath(innerW / 2, innerD / 2, innerChamfer);
  shape.holes.push(hole);

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: height,
    steps: 1,
    bevelEnabled: false,
  });
  geo.rotateX(-Math.PI / 2);
  geo.translate(0, -height / 2, 0);
  geo.computeVertexNormals();
  return geo;
}

function clampCorridorZ(z: number): number {
  return Math.max(CORRIDOR_Z_MIN, Math.min(CORRIDOR_Z_MAX, z));
}

function isInsideAnyIsland(
  x: number,
  z: number,
  placements: readonly CampusIslandPlacement[],
): boolean {
  const halfW = FLOOR_WIDTH / 2 + 0.8;
  const halfD = FLOOR_DEPTH / 2 + 0.8;
  for (const p of placements) {
    if (
      x >= p.x - halfW &&
      x <= p.x + halfW &&
      z >= p.z - halfD &&
      z <= p.z + halfD
    ) {
      return true;
    }
  }
  return false;
}

function buildPcbCorridorCurve(
  startX: number,
  startZ: number,
  endX: number,
  endZ: number,
  laneZ: number,
  placements: readonly CampusIslandPlacement[],
): { curve: THREE.CatmullRomCurve3; corridorMidX: number; corridorMidZ: number } {
  const safeLaneZ = clampCorridorZ(laneZ);
  const dx = endX - startX;
  const absDx = Math.abs(dx);
  const signX = dx >= 0 ? 1 : -1;

  const signStart = safeLaneZ >= startZ ? 1 : -1;
  const signEnd = endZ >= safeLaneZ ? 1 : -1;

  const points: THREE.Vector3[] = [new THREE.Vector3(startX, SUBFLOOR_Y, startZ)];

  if (absDx < 1.2) {
    points.push(
      new THREE.Vector3(startX, SUBFLOOR_Y, (startZ + safeLaneZ) * 0.5),
      new THREE.Vector3((startX + endX) * 0.5, SUBFLOOR_Y, safeLaneZ),
      new THREE.Vector3(endX, SUBFLOOR_Y, (safeLaneZ + endZ) * 0.5),
    );
  } else {
    const chamfer = Math.min(
      0.85,
      absDx * 0.28,
      Math.abs(safeLaneZ - startZ) * 0.45,
      Math.abs(endZ - safeLaneZ) * 0.45,
    );
    const entryLeadZ = safeLaneZ - signStart * chamfer;
    const exitLeadZ = safeLaneZ + signEnd * chamfer;
    const cornerStartX = startX + signX * chamfer;
    const cornerEndX = endX - signX * chamfer;

    if (Math.abs(entryLeadZ - startZ) > 0.3) {
      points.push(new THREE.Vector3(startX, SUBFLOOR_Y, (startZ + entryLeadZ) * 0.5));
    }
    points.push(new THREE.Vector3(startX, SUBFLOOR_Y, entryLeadZ));
    points.push(new THREE.Vector3(cornerStartX, SUBFLOOR_Y, safeLaneZ));

    const midX = (cornerStartX + cornerEndX) * 0.5;
    if (Math.abs(cornerEndX - cornerStartX) > 2.4) {
      points.push(new THREE.Vector3(midX, SUBFLOOR_Y, safeLaneZ));
    }

    points.push(new THREE.Vector3(cornerEndX, SUBFLOOR_Y, safeLaneZ));
    points.push(new THREE.Vector3(endX, SUBFLOOR_Y, exitLeadZ));
    if (Math.abs(endZ - exitLeadZ) > 0.3) {
      points.push(new THREE.Vector3(endX, SUBFLOOR_Y, (exitLeadZ + endZ) * 0.5));
    }
  }

  points.push(new THREE.Vector3(endX, SUBFLOOR_Y, endZ));

  let midX = (startX + endX) * 0.5;
  let midZ = safeLaneZ;
  if (isInsideAnyIsland(midX, midZ, placements)) {
    midX = startX;
    midZ = clampCorridorZ((CORRIDOR_Z_MIN + CORRIDOR_Z_MAX) * 0.5);
  }

  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal', 0.35);
  return { curve, corridorMidX: midX, corridorMidZ: midZ };
}

function createCometShaderMaterial(
  colorHex: string,
  speed: number,
  repeats: number,
  intensity: number,
  additive: boolean,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(colorHex) },
      uSpeed: { value: speed },
      uRepeats: { value: repeats },
      uIntensity: { value: intensity },
    },
    vertexShader: COMET_VERTEX_SHADER,
    fragmentShader: COMET_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
  });
}

export function buildCampusConduitsAndFloor(
  placements: readonly CampusIslandPlacement[],
  links: readonly CrossServiceLink[],
  gradientMap: THREE.DataTexture,
  podSummaryByDeptId?: ReadonlyMap<string, CampusPodSummary>,
): CampusConduitsHandle {
  const root = new THREE.Group();
  root.name = 'CampusConduitsAndFloor';

  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  const textures: THREE.Texture[] = [];
  const animatedShaderMats: THREE.ShaderMaterial[] = [];
  const pulsingMaterials: Array<{
    material: THREE.MeshBasicMaterial;
    baseColor: THREE.Color;
    speed: number;
  }> = [];

  const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geometries.push(g);
    return g;
  };
  const trackMat = <T extends THREE.Material>(m: T): T => {
    materials.push(m);
    return m;
  };
  const trackTex = <T extends THREE.Texture>(t: T): T => {
    textures.push(t);
    return t;
  };

  // 1. Obsidian Carbon Ground Plane
  const groundTex = trackTex(createTechGridTexture());
  const groundGeo = trackGeo(new THREE.PlaneGeometry(GROUND_WIDTH, GROUND_DEPTH));
  const groundMat = trackMat(
    new THREE.MeshToonMaterial({
      map: groundTex,
      color: 0xffffff,
      gradientMap,
    }),
  );
  const groundMesh = new THREE.Mesh(groundGeo, groundMat);
  groundMesh.rotation.x = -Math.PI / 2;
  groundMesh.position.set(0, GROUND_Y, 0);
  groundMesh.receiveShadow = true;
  root.add(groundMesh);

  // Shared platform, perimeter, bollard & pylon geometries
  const pedestalGeo = trackGeo(
    createChamferedSlabGeometry(
      PEDESTAL_WIDTH,
      PEDESTAL_HEIGHT,
      PEDESTAL_DEPTH,
      PEDESTAL_CHAMFER,
    ),
  );
  const subStepGeo = trackGeo(
    createChamferedSlabGeometry(
      PEDESTAL_WIDTH + 0.5,
      0.04,
      PEDESTAL_DEPTH + 0.5,
      PEDESTAL_CHAMFER + 0.1,
    ),
  );
  const frameGeo = trackGeo(
    createChamferedRingGeometry(
      FRAME_OUTER_W,
      FRAME_OUTER_D,
      FRAME_INNER_W,
      FRAME_INNER_D,
      FRAME_HEIGHT,
      PEDESTAL_CHAMFER + 0.12,
      PEDESTAL_CHAMFER + 0.04,
    ),
  );

  const bollardBaseGeo = trackGeo(new THREE.CylinderGeometry(0.16, 0.2, 0.34, 8));
  const bollardCapGeo = trackGeo(new THREE.CylinderGeometry(0.12, 0.14, 0.12, 8));
  const bollardBeaconGeo = trackGeo(new THREE.CylinderGeometry(0.145, 0.145, 0.1, 8));

  const pylonFootGeo = trackGeo(new THREE.BoxGeometry(0.82, 0.34, 0.64));
  const pylonBaseGeo = trackGeo(new THREE.BoxGeometry(0.92, 0.14, 0.72));
  const pylonTowerGeo = trackGeo(new THREE.BoxGeometry(0.62, 1.14, 0.42));
  const pylonCapGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.08, 0.48));
  const pylonStripGeo = trackGeo(new THREE.BoxGeometry(0.14, 0.96, 0.45));
  const pylonSocketGeo = trackGeo(new THREE.BoxGeometry(0.28, 0.16, 0.48));

  const matPedestalTop = trackMat(
    new THREE.MeshToonMaterial({ color: '#272834', gradientMap }),
  );
  const matPedestalSide = trackMat(
    new THREE.MeshToonMaterial({ color: '#1c1d26', gradientMap }),
  );
  const matSubStep = trackMat(
    new THREE.MeshToonMaterial({ color: '#1c1d26', gradientMap }),
  );
  const matDarkHardware = trackMat(
    new THREE.MeshToonMaterial({ color: COLOR_PYLON_RESTING, gradientMap }),
  );
  const matHardwareTrim = trackMat(
    new THREE.MeshToonMaterial({ color: COLOR_GUNMETAL, gradientMap }),
  );
  const matTrench = trackMat(
    new THREE.MeshToonMaterial({ color: '#0e0f15', gradientMap }),
  );

  const placementByKey = new Map<string, CampusIslandPlacement>();

  const buildPylon = (
    x: number,
    z: number,
    coreColor: string,
    pulseSpeed: number,
    pulseActive: boolean,
  ) => {
    const pylonGroup = new THREE.Group();
    pylonGroup.position.set(x, 0, z);

    const foot = new THREE.Mesh(pylonFootGeo, matSubStep);
    foot.position.set(0, -0.5, 0);
    foot.castShadow = true;
    foot.receiveShadow = true;

    const base = new THREE.Mesh(pylonBaseGeo, matHardwareTrim);
    base.position.set(0, -0.34, 0);
    base.castShadow = true;
    base.receiveShadow = true;

    const tower = new THREE.Mesh(pylonTowerGeo, matDarkHardware);
    tower.position.set(0, 0.3, 0);
    tower.castShadow = true;
    tower.receiveShadow = true;

    const cap = new THREE.Mesh(pylonCapGeo, matHardwareTrim);
    cap.position.set(0, 0.91, 0);
    cap.castShadow = true;

    const stripMat = trackMat(new THREE.MeshBasicMaterial({ color: coreColor }));
    if (pulseActive) {
      pulsingMaterials.push({
        material: stripMat,
        baseColor: new THREE.Color(coreColor),
        speed: pulseSpeed,
      });
    }

    const strip = new THREE.Mesh(pylonStripGeo, stripMat);
    strip.position.set(0, 0.3, 0);

    const socket = new THREE.Mesh(pylonSocketGeo, stripMat);
    socket.position.set(0, -0.56, 0);

    pylonGroup.add(foot, base, tower, cap, strip, socket);
    root.add(pylonGroup);
  };

  // 2 & 3. Chamfered Island Platforms, Gunmetal/Status Perimeter Frames, Corner Bollards & Edge Pylons
  for (const p of placements) {
    placementByKey.set(p.dept.id, p);
    if (p.dept.targetId) {
      placementByKey.set(p.dept.targetId, p);
    }

    const summary = podSummaryByDeptId?.get(p.dept.id);
    const { color: statusColor, active } = resolveDepartmentStatusColor(
      p.dept,
      summary,
    );

    const pedestal = new THREE.Mesh(pedestalGeo, [
      matPedestalTop,
      matPedestalSide,
    ]);
    pedestal.position.set(p.x, PEDESTAL_Y, p.z);
    pedestal.castShadow = true;
    pedestal.receiveShadow = true;
    root.add(pedestal);

    const subStep = new THREE.Mesh(subStepGeo, matSubStep);
    subStep.position.set(p.x, -0.65, p.z);
    subStep.receiveShadow = true;
    root.add(subStep);

    const frameMat = trackMat(new THREE.MeshBasicMaterial({ color: statusColor }));
    if (active) {
      pulsingMaterials.push({
        material: frameMat,
        baseColor: new THREE.Color(statusColor),
        speed:
          summary?.conduitTone === 'rose' || p.dept.status === 'negotiating'
            ? 3.2
            : 1.8,
      });
    }
    const frame = new THREE.Mesh(frameGeo, frameMat);
    frame.position.set(p.x, FRAME_Y, p.z);
    root.add(frame);

    // 4 corner status beacon bollards strictly outside the 26x18 room
    const beaconMat = trackMat(new THREE.MeshBasicMaterial({ color: statusColor }));
    if (active) {
      pulsingMaterials.push({
        material: beaconMat,
        baseColor: new THREE.Color(statusColor),
        speed:
          summary?.conduitTone === 'rose' || p.dept.status === 'negotiating'
            ? 3.8
            : 2.1,
      });
    }

    const cornerOffsets: readonly [number, number][] = [
      [-13.5, -9.5],
      [13.5, -9.5],
      [-13.5, 9.5],
      [13.5, 9.5],
    ];
    for (const [cx, cz] of cornerOffsets) {
      const bollard = new THREE.Group();
      bollard.position.set(p.x + cx, 0, p.z + cz);

      const post = new THREE.Mesh(bollardBaseGeo, matDarkHardware);
      post.position.set(0, -0.21, 0);
      post.castShadow = true;

      const beacon = new THREE.Mesh(bollardBeaconGeo, beaconMat);
      beacon.position.set(0, 0.01, 0);

      const cap = new THREE.Mesh(bollardCapGeo, matHardwareTrim);
      cap.position.set(0, 0.12, 0);
      cap.castShadow = true;

      bollard.add(post, beacon, cap);
      root.add(bollard);
    }

    // Edge Gateway Pylons (quiet titanium-zinc when resting, semantic tone when active)
    if (p.dept.kind === 'fleet_command') {
      buildPylon(
        p.x,
        p.z + PYLON_OFFSET_Z,
        active ? statusColor : COLOR_PYLON_RESTING,
        active ? 3.0 : 1.0,
        active,
      );
    } else {
      buildPylon(
        p.x + COMMAND_PORT_OFFSET_X,
        p.z - PYLON_OFFSET_Z,
        active ? statusColor : COLOR_PYLON_RESTING,
        active ? 2.8 : 1.0,
        active,
      );
      buildPylon(
        p.x + SERVICE_PORT_OFFSET_X,
        p.z - PYLON_OFFSET_Z,
        active ? statusColor : COLOR_PYLON_RESTING,
        active ? 2.6 : 1.0,
        active,
      );
    }
  }

  // 4. Hybrid Data Conduits (Sub-floor PCB traces + Active Overhead Laser Arcs)
  const addSubfloorConduit = (
    curve: THREE.CatmullRomCurve3,
    colorHex: string,
    active: boolean,
  ) => {
    const curveLen = Math.max(4, curve.getLength());
    const tubularSegments = Math.max(28, Math.min(96, Math.round(curveLen * 2.2)));

    // Dark recessed trench bed under the fiber
    const trenchGeo = trackGeo(
      new THREE.TubeGeometry(curve, tubularSegments, TRENCH_RADIUS, 6, false),
    );
    trenchGeo.translate(0, -SUBFLOOR_Y, 0);
    trenchGeo.scale(1, 0.18, 1);
    trenchGeo.translate(0, TRENCH_Y, 0);
    const trenchMesh = new THREE.Mesh(trenchGeo, matTrench);
    trenchMesh.receiveShadow = true;
    trenchMesh.renderOrder = 1;
    root.add(trenchMesh);

    // Subtle sub-floor PCB trace when resting, luminous comet fiber when active
    const tubeGeo = trackGeo(
      new THREE.TubeGeometry(curve, tubularSegments, SUBFLOOR_RADIUS, 10, false),
    );
    const repeats = Math.max(2, Math.round(curveLen / 9));
    const speed = active ? 0.92 : 0.25;
    const intensity = active ? 1.95 : 0.55;
    const fiberMat = trackMat(
      createCometShaderMaterial(colorHex, speed, repeats, intensity, false),
    );
    animatedShaderMats.push(fiberMat);

    const fiberMesh = new THREE.Mesh(tubeGeo, fiberMat);
    fiberMesh.renderOrder = 2;
    root.add(fiberMesh);
  };

  const addOverheadLaserArc = (
    fromX: number,
    fromZ: number,
    toX: number,
    toZ: number,
    colorHex: string,
    corridorPullZ = 0,
  ) => {
    const midX = (fromX + toX) * 0.5;
    const midZ = (fromZ + toZ) * 0.5 + corridorPullZ;
    const arcCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(fromX, OVERHEAD_PORT_Y, fromZ),
      new THREE.Vector3(midX, OVERHEAD_ARC_HEIGHT, midZ),
      new THREE.Vector3(toX, OVERHEAD_PORT_Y, toZ),
    ]);
    const arcLen = Math.max(6, arcCurve.getLength());
    const arcGeo = trackGeo(
      new THREE.TubeGeometry(arcCurve, 44, OVERHEAD_RADIUS, 8, false),
    );
    const repeats = Math.max(2, Math.round(arcLen / 8));
    const arcMat = trackMat(
      createCometShaderMaterial(colorHex, 1.15, repeats, 2.25, true),
    );
    animatedShaderMats.push(arcMat);

    const arcMesh = new THREE.Mesh(arcGeo, arcMat);
    arcMesh.renderOrder = 3;
    root.add(arcMesh);
  };

  // A. Command Bus: Security HQ south pylon -> corridor trunk -> each Service Pod north command port
  const fleetCmd = placements.find((p) => p.dept.kind === 'fleet_command');
  const repos = placements.filter((p) => p.dept.kind === 'repo_department');

  if (fleetCmd) {
    const fcPortX = fleetCmd.x;
    const fcPortZ = fleetCmd.z + PYLON_OFFSET_Z;
    const fcActive = isDepartmentActive(fleetCmd.dept);

    repos.forEach((repo, idx) => {
      const repoPortX = repo.x + COMMAND_PORT_OFFSET_X;
      const repoPortZ = repo.z - PYLON_OFFSET_Z;
      const laneZ = clampCorridorZ(-3.15 + (idx % 3) * 0.35);
      const repoSummary = podSummaryByDeptId?.get(repo.dept.id);

      const hasOverheadArc = podSummaryByDeptId
        ? Boolean(repoSummary?.hasActiveConduit)
        : fcActive || isDepartmentActive(repo.dept);

      const arcColor = repoSummary?.hasActiveConduit
        ? resolveConduitToneColor(repoSummary.conduitTone)
        : COLOR_AMBER;

      const { curve } = buildPcbCorridorCurve(
        fcPortX,
        fcPortZ,
        repoPortX,
        repoPortZ,
        laneZ,
        placements,
      );
      addSubfloorConduit(
        curve,
        hasOverheadArc ? arcColor : COLOR_SUBFLOOR_RESTING,
        hasOverheadArc,
      );

      if (hasOverheadArc) {
        addOverheadLaserArc(fcPortX, fcPortZ, repoPortX, repoPortZ, arcColor);
      }
    });
  }

  // B. Service Mesh: producer service port -> corridor -> consumer service port
  const midpointAnchors: ConduitMidpointAnchor[] = [];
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
        : from.x + SERVICE_PORT_OFFSET_X + (pairIdx % 2 === 0 ? 0 : -0.35);
    const fromPortZ =
      from.dept.kind === 'fleet_command'
        ? from.z + PYLON_OFFSET_Z
        : from.z - PYLON_OFFSET_Z;

    const toPortX =
      to.dept.kind === 'fleet_command'
        ? to.x
        : to.x + SERVICE_PORT_OFFSET_X + (pairIdx % 2 === 0 ? 0 : 0.35);
    const toPortZ =
      to.dept.kind === 'fleet_command'
        ? to.z + PYLON_OFFSET_Z
        : to.z - PYLON_OFFSET_Z;

    const laneZ = clampCorridorZ(-0.9 - ((idx + pairIdx) % 4) * 0.42);
    const linkColor = resolveProtocolColor(link.protocol);
    const active = podSummaryByDeptId
      ? Boolean(
          podSummaryByDeptId.get(from.dept.id)?.hasActiveConduit ||
            podSummaryByDeptId.get(to.dept.id)?.hasActiveConduit,
        )
      : isDepartmentActive(from.dept) || isDepartmentActive(to.dept);

    const { curve, corridorMidX, corridorMidZ } = buildPcbCorridorCurve(
      fromPortX,
      fromPortZ,
      toPortX,
      toPortZ,
      laneZ,
      placements,
    );
    addSubfloorConduit(curve, linkColor, active);

    midpointAnchors.push({
      id: `${link.producerServiceId}->${link.consumerServiceId}:${link.protocol}:${idx}`,
      label: link.protocol.toUpperCase(),
      color: linkColor,
      x: corridorMidX,
      y: 0.25,
      z: corridorMidZ,
      active,
    });

    if (active) {
      const sameSouthRow =
        from.dept.kind === 'repo_department' && to.dept.kind === 'repo_department';
      addOverheadLaserArc(
        fromPortX,
        fromPortZ,
        toPortX,
        toPortZ,
        linkColor,
        sameSouthRow ? -1.4 - pairIdx * 0.4 : 0,
      );
    }
  });

  const update = (elapsedSec: number) => {
    for (const mat of animatedShaderMats) {
      const timeUniform = mat.uniforms.uTime;
      if (timeUniform) {
        timeUniform.value = elapsedSec;
      }
    }
    for (const item of pulsingMaterials) {
      const pulse = 0.85 + 0.25 * (0.5 + 0.5 * Math.sin(elapsedSec * item.speed));
      item.material.color.copy(item.baseColor).multiplyScalar(pulse);
    }
  };

  const dispose = () => {
    for (const geo of geometries) {
      geo.dispose();
    }
    for (const mat of materials) {
      mat.dispose();
    }
    for (const tex of textures) {
      tex.dispose();
    }
    root.clear();
  };

  return {
    root,
    midpointAnchors,
    update,
    dispose,
  };
}
