import * as THREE from 'three';
import { createCometShaderMaterial } from './shaders';
import {
  TRENCH_RADIUS,
  SUBFLOOR_Y,
  TRENCH_Y,
  SUBFLOOR_RADIUS,
  OVERHEAD_PORT_Y,
  OVERHEAD_ARC_HEIGHT,
  OVERHEAD_RADIUS,
} from './dimensions';

export function createDataConduitBuilders(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matTrench: THREE.MeshToonMaterial,
  root: THREE.Group,
  trackMat: <T extends THREE.Material>(m: T) => T,
  animatedShaderMats: THREE.ShaderMaterial[],
) {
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

  return { addSubfloorConduit, addOverheadLaserArc };
}
