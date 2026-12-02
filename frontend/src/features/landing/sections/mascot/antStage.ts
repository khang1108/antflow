import * as THREE from 'three';
import { createStoryScene, SHOTS } from './antStageScene';
import { disposeObject } from './antStageResources';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';
import antGlbUrl from '../../../../assets/dws-ant-3d/DWS_Ant_Tall_MultiJoint.glb?url';
import type { AntClip } from '../../data/landingContent';

import type { AntStageOptions } from './antStage.types';
export type { AntStoryState, AntStageOptions } from './antStage.types';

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
  const studio = createStoryScene(canvas, onUnavailable);
  if (!studio) return () => {};
  let disposed = false;
  const { renderer, scene, pmrem, room, envTarget, camera, lamp, rim, floor, stage, edge, glow, pivot } = studio;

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
