import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { radialTexture, beamGradientTexture } from './antStageResources';

/** Camera shot per beat: [orbit angle, distance, height, ant x offset, ant turn]. */
type Shot = readonly [number, number, number, number, number];
export const SHOTS: readonly Shot[] = [
  [0, 8.6, 1.9, 2.0, -0.35],
  [0.35, 7.7, 2.2, 2.0, 0.5],
  [-0.3, 7.1, 1.8, 1.9, -0.2],
  [0.5, 8.0, 2.7, 2.0, 0.7],
  [-0.15, 6.8, 1.7, 1.8, 0.1],
  [0, 9.0, 1.6, 2.0, 0],
];

export function createStoryScene(canvas: HTMLCanvasElement, onUnavailable: () => void) {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
  } catch {
    onUnavailable();
    return null;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  // three r18x removed PCFSoftShadowMap; PCFShadowMap is its soft-filtered successor.
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envTarget = pmrem.fromScene(room, 0.04);
  scene.environment = envTarget.texture;
  // Low ambient bounce so the white body is shaped by the key and rim, not flattened.
  scene.environmentIntensity = 0.32;

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  // Key: warm, tight, from above-front-left. Casts the only shadow.
  const lamp = new THREE.SpotLight(0xffe8cc, 150, 18, Math.PI / 7, 0.65, 1.3);
  lamp.position.set(-2.4, 5.2, 3.6);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(1024, 1024);
  lamp.shadow.bias = -0.0004;
  scene.add(lamp);
  // Rim: behind the ant, tinted with the beat's status colour so the silhouette reads.
  const rim = new THREE.SpotLight(0xa1a1aa, 60, 14, Math.PI / 5, 0.8, 1.2);
  rim.position.set(2.2, 3.4, -3.6);
  scene.add(rim);
  const kicker = new THREE.DirectionalLight(0x9aa4ff, 0.7);
  kicker.position.set(-4, 1.5, -2);
  scene.add(kicker);
  scene.add(new THREE.HemisphereLight(0x8a8f9c, 0x08080a, 0.35));

  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(6, 64),
    new THREE.ShadowMaterial({ opacity: 0.55 }),
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.12;
  floor.receiveShadow = true;
  scene.add(floor);

  // Stage: a low brushed-metal plinth with a status-coloured edge and floor glow.
  const stage = new THREE.Group();
  scene.add(stage);
  const plinth = new THREE.Mesh(
    new THREE.CylinderGeometry(1.2, 1.28, 0.12, 96),
    new THREE.MeshStandardMaterial({ color: 0x18181c, roughness: 0.62, metalness: 0.35 }),
  );
  plinth.position.y = -0.06;
  plinth.receiveShadow = true;
  stage.add(plinth);
  const edge = new THREE.Mesh(
    new THREE.TorusGeometry(1.205, 0.006, 8, 160),
    new THREE.MeshBasicMaterial({ color: 0xa1a1aa }),
  );
  edge.rotation.x = Math.PI / 2;
  stage.add(edge);
  const glowTexture = radialTexture();
  const glow = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 6),
    new THREE.MeshBasicMaterial({
      map: glowTexture,
      color: 0xa1a1aa,
      transparent: true,
      opacity: 0.55,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  glow.rotation.x = -Math.PI / 2;
  glow.position.y = -0.115;
  stage.add(glow);
  // A soft shaft of light falling onto the plinth.
  const beamTexture = beamGradientTexture();
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.35, 1.3, 4.4, 64, 1, true),
    new THREE.MeshBasicMaterial({
      map: beamTexture,
      color: 0xfff1dc,
      transparent: true,
      opacity: 0.05,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  beam.position.y = 2.2;
  stage.add(beam);
  const pivot = new THREE.Group();
  scene.add(pivot);

  return { renderer, scene, pmrem, room, envTarget, camera, lamp, rim, floor, stage, edge, glow, pivot };
}
