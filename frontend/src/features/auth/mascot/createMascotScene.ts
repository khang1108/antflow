import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';

export function createMascotScene(container: HTMLDivElement, renderer: THREE.WebGLRenderer) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    36,
    container.clientWidth / Math.max(1, container.clientHeight),
    0.1,
    100,
  );
  camera.position.set(0, 0, 6.2);

  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.9;
  container.appendChild(renderer.domElement);

  // Subtle studio PBR reflections
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const envTarget = pmrem.fromScene(room, 0.04);
  scene.environment = envTarget.texture;
  scene.environmentIntensity = 0.28;

  // Clean white key + rim lighting
  const keyLight = new THREE.DirectionalLight(0xffffff, 1.15);
  keyLight.position.set(2.2, 3.0, 3.5);
  scene.add(keyLight);

  const whiteRim = new THREE.DirectionalLight(0xffffff, 2.0);
  whiteRim.position.set(3.0, 1.2, -2.5);
  scene.add(whiteRim);

  const coolFill = new THREE.DirectionalLight(0x94a3b8, 0.55);
  coolFill.position.set(-3.0, -1.0, 2.0);
  scene.add(coolFill);

  const pivot = new THREE.Group();
  scene.add(pivot);

  return { reducedMotion, scene, camera, pmrem, room, envTarget, pivot };
}
