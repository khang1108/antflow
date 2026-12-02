import type { ResourceTracker } from '../shared/resourceTracker';
import * as THREE from 'three';
import type { StageRoomId } from '../../model/types';
import { CAMPUS_BRIDGES, CAMPUS_ROOMS_BY_ID } from '../../simulation/campusLayout';
import { COMET_VERTEX_SHADER, COMET_FRAGMENT_SHADER } from './cometShaders';

export function buildBridgeConduits(
  tracker: ResourceTracker,
  root: THREE.Group,
) {
  // Add 4 sub-bridge glowing GLSL conduits after static bake
  const bridgeConduits: Array<{
    fromRoom: StageRoomId;
    toRoom: StageRoomId;
    material: THREE.ShaderMaterial;
    baseColor: THREE.Color;
  }> = [];

  for (const bridge of CAMPUS_BRIDGES) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(bridge.x1, -0.34, bridge.z1),
      new THREE.Vector3((bridge.x1 + bridge.x2) / 2, -0.34, (bridge.z1 + bridge.z2) / 2),
      new THREE.Vector3(bridge.x2, -0.34, bridge.z2),
    ]);
    const colorHex =
      CAMPUS_ROOMS_BY_ID.get(bridge.toRoom)?.accentColor ??
      CAMPUS_ROOMS_BY_ID.get(bridge.fromRoom)?.accentColor ??
      '#38bdf8';
    const conduitMat = tracker.trackMat(
      new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uColor: { value: new THREE.Color(colorHex) },
          uSpeed: { value: 0.35 },
          uRepeats: { value: 2 },
          uIntensity: { value: 0.76 },
        },
        vertexShader: COMET_VERTEX_SHADER,
        fragmentShader: COMET_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
      }),
    );
    const tube = new THREE.Mesh(
      tracker.trackGeo(new THREE.TubeGeometry(curve, 16, 0.065, 8, false)),
      conduitMat,
    );
    tube.matrixAutoUpdate = false;
    tube.updateMatrix();
    root.add(tube);
    bridgeConduits.push({
      fromRoom: bridge.fromRoom,
      toRoom: bridge.toRoom,
      material: conduitMat,
      baseColor: new THREE.Color(colorHex),
    });
  }

  return { bridgeConduits };
}
