import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import antGlbUrl from '../../../../assets/dws-ant-3d/DWS_Ant_Tall_MultiJoint.glb?url';
import type { AntClip } from '../../data/landingContent';

/** Scroll position inside the pinned story: `f` runs 0…beats, `active` is floor(f). */
export interface AntStoryState {
  f: number;
  active: number;
}

export interface AntStageOptions {
  canvas: HTMLCanvasElement;
  beats: readonly { clip: AntClip; color: string }[];
  getState: () => AntStoryState;
  reducedMotion: boolean;
  /** Called when WebGL or the model is unavailable; the caller should drop the canvas. */
  onUnavailable: () => void;
}

/** Camera shot per beat: [orbit angle, distance, height, ant x offset, ant turn]. */
type Shot = readonly [number, number, number, number, number];
const SHOTS: readonly Shot[] = [
  [0, 8.6, 1.9, 2.0, -0.35],
  [0.35, 7.7, 2.2, 2.0, 0.5],
  [-0.3, 7.1, 1.8, 1.9, -0.2],
  [0.5, 8.0, 2.7, 2.0, 0.7],
  [-0.15, 6.8, 1.7, 1.8, 0.1],
  [0, 9.0, 1.6, 2.0, 0],
];

/**
 * Builds the monochrome studio scene for the mascot story and starts its render
 * loop. Returns a disposer that stops the loop and frees every GPU resource.
 */
export function createAntStage({
  canvas,
  beats,
  getState,
  reducedMotion: reduce,
  onUnavailable,
}: AntStageOptions): () => void {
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
    return () => {};
  }

  let disposed = false;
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

  let mixer: THREE.AnimationMixer | null = null;
  let model: THREE.Object3D | null = null;
  const actions = new Map<string, THREE.AnimationAction>();
  let current: THREE.AnimationAction | null = null;
  let head: THREE.Object3D | null = null;
  let visor: THREE.MeshStandardMaterial | null = null;

  const ptr = { x: 0, y: 0 };
  const onPointerMove = (e: PointerEvent) => {
    ptr.x = (e.clientX / window.innerWidth) * 2 - 1;
    ptr.y = (e.clientY / window.innerHeight) * 2 - 1;
  };
  window.addEventListener('pointermove', onPointerMove, { passive: true });

  const play = (name: AntClip) => {
    const a = actions.get(name) ?? actions.get('Idle');
    if (!a || a === current) return;
    a.reset();
    a.setEffectiveWeight(1);
    a.enabled = true;
    if (name === 'Celebrate' || name === 'Wave') a.setLoop(THREE.LoopRepeat, Infinity);
    a.play();
    if (current) current.crossFadeTo(a, 0.45, false);
    current = a;
  };

  const onModel = (gltf: GLTF) => {
    if (disposed) {
      disposeObject(gltf.scene);
      return;
    }
    const m = gltf.scene;
    m.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m);
    const size = new THREE.Vector3();
    const c = new THREE.Vector3();
    box.getSize(size);
    box.getCenter(c);
    const sc = 2.4 / (size.y || 1);
    m.scale.setScalar(sc);
    m.position.set(-c.x * sc, -box.min.y * sc, -c.z * sc);
    m.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      o.castShadow = true;
      // With less environment light the face screen goes dull; let emissive parts glow.
      const mats: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
      for (const mat of mats) {
        if (!(mat instanceof THREE.MeshStandardMaterial)) continue;
        if (mat.name === 'visor') visor = mat;
        else if (mat.emissive.getHex() !== 0) mat.emissiveIntensity *= 2.4;
      }
    });
    pivot.add(m);
    model = m;
    lamp.target = pivot;
    head = m.getObjectByName('BONE_Head') ?? null;
    mixer = new THREE.AnimationMixer(m);
    for (const clip of gltf.animations) actions.set(clip.name, mixer.clipAction(clip));
    play(reduce ? 'Idle' : 'Wave');
  };

  new GLTFLoader().load(antGlbUrl, onModel, undefined, () => {
    if (!disposed) onUnavailable();
  });

  let narrow = false;
  const fit = () => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    narrow = w < 900;
  };
  const resizeObserver = new ResizeObserver(fit);
  resizeObserver.observe(canvas);
  fit();

  let visible = true;
  const intersectionObserver = new IntersectionObserver((entries) => {
    visible = entries[0]?.isIntersecting ?? visible;
  });
  intersectionObserver.observe(canvas);

  const cam = { a: 0, d: 9.4, h: 1.9, x: 2.0, t: -0.35 };
  const tint = new THREE.Color();
  const col = new THREE.Color(0xa1a1aa);
  let last = -1;
  const timer = new THREE.Timer();
  timer.connect(document);
  let frame = 0;

  const tick = () => {
    frame = requestAnimationFrame(tick);
    if (!visible) return;
    timer.update();
    const dt = Math.min(timer.getDelta(), 0.05);
    const t = timer.getElapsed();
    const st = getState();
    const i = st.active;
    const frac = st.f - i;
    const beat = beats[i];
    if (i !== last && beat) {
      last = i;
      if (!reduce) play(beat.clip);
    }
    const A = SHOTS[i] ?? SHOTS[0]!;
    const B = SHOTS[Math.min(i + 1, SHOTS.length - 1)] ?? A;
    const bl = frac > 0.75 ? (frac - 0.75) / 0.25 : 0;
    const tgt = A.map((v, k) => v + ((B[k] ?? v) - v) * bl);
    const k = Math.min(1, dt * (reduce ? 20 : 2.6));
    cam.a += ((tgt[0] ?? cam.a) - cam.a) * k;
    cam.d += ((tgt[1] ?? cam.d) - cam.d) * k;
    cam.h += ((tgt[2] ?? cam.h) - cam.h) * k;
    cam.x += ((tgt[3] ?? cam.x) - cam.x) * k;
    cam.t += ((tgt[4] ?? cam.t) - cam.t) * k;
    const ox = narrow ? 0 : cam.x;
    const dist = narrow ? cam.d + 2.2 : cam.d;
    pivot.position.x = ox;
    stage.position.x = ox;
    floor.position.x = ox;
    pivot.rotation.y = cam.t + (reduce ? 0 : Math.sin(t * 0.35) * 0.04);
    camera.position.set(ox * 0.35 + Math.sin(cam.a) * dist, cam.h, Math.cos(cam.a) * dist);
    camera.lookAt(ox * 0.55, narrow ? 1.5 : 1.3, 0);
    if (beat) {
      tint.set(beat.color);
      col.lerp(tint, Math.min(1, dt * 3));
      rim.color.copy(col);
      edge.material.color.copy(col);
      glow.material.color.copy(col);
      // The face screen glows in the beat's status colour.
      if (visor) {
        visor.emissive.copy(col);
        visor.emissiveIntensity = 0.22 + (reduce ? 0 : Math.sin(t * 2.2) * 0.04);
      }
    }
    glow.material.opacity = 0.32 + (reduce ? 0 : Math.sin(t * 1.6) * 0.06);
    if (mixer) mixer.update(dt);
    // Head follows the pointer for this frame only, so the clip keeps owning the bone.
    const hy = head ? head.rotation.y : 0;
    if (head && !reduce) head.rotation.y = hy + ptr.x * 0.18;
    renderer.render(scene, camera);
    if (head) head.rotation.y = hy;
  };
  tick();

  return () => {
    disposed = true;
    cancelAnimationFrame(frame);
    timer.dispose();
    window.removeEventListener('pointermove', onPointerMove);
    resizeObserver.disconnect();
    intersectionObserver.disconnect();
    mixer?.stopAllAction();
    if (model) disposeObject(model);
    disposeObject(floor);
    disposeObject(stage);
    lamp.shadow.map?.dispose();
    envTarget.dispose();
    room.dispose();
    pmrem.dispose();
    renderer.dispose();
  };
}

/** White radial falloff, tinted per beat through the material colour. */
function radialTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, 'rgba(255,255,255,0.9)');
    grad.addColorStop(0.22, 'rgba(255,255,255,0.35)');
    grad.addColorStop(0.55, 'rgba(255,255,255,0.06)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 256, 256);
  }
  const texture = new THREE.CanvasTexture(c);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

/** Vertical fade for the light shaft: bright at the floor, gone at the top. */
function beamGradientTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 256;
  const g = c.getContext('2d');
  if (g) {
    const grad = g.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, 'rgba(255,255,255,0)');
    grad.addColorStop(0.7, 'rgba(255,255,255,0.5)');
    grad.addColorStop(1, 'rgba(255,255,255,1)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 4, 256);
  }
  return new THREE.CanvasTexture(c);
}

function disposeObject(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    const materials: THREE.Material[] = Array.isArray(o.material) ? o.material : [o.material];
    for (const material of materials) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) value.dispose();
      }
      material.dispose();
    }
  });
}
