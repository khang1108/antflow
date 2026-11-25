import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import {
  ANIMATION_CONFIG,
  applyCharacterAnimationPose,
  applySelectionRingEffect,
  applyStatusMaterialEffect,
  findMatchingAnimationClip,
  quantizeAnimationTime,
} from '../behavior';
import {
  OFFICE_TOKENS,
  type CharacterAccessory,
  type CharacterHairStyle,
  type CharacterVisualPreset,
} from '../model/tokens';
import type { LogicalAction, WorkerStatus } from '../model/types';

export interface CharacterVisualInstance {
  root: THREE.Group;
  pickTargets: THREE.Object3D[];
  playAction: (
    action: LogicalAction,
    options?: { speed?: number; transitionMs?: number },
  ) => void;
  setTransform: (x: number, y: number, z: number, rotationY: number) => void;
  setBodyScale: (sx: number, sy: number, sz: number) => void;
  setSelected: (selected: boolean) => void;
  setHovered: (hovered: boolean) => void;
  setStatusTint: (status: WorkerStatus) => void;
  update: (
    delta: number,
    opts: { steppedRetro: boolean; reducedMotion: boolean },
  ) => void;
  getLabelWorldPosition: (target: THREE.Vector3) => THREE.Vector3;
  dispose: () => void;
}

function createPixelFaceTexture(skinColor: string, hairColor: string): THREE.CanvasTexture {
  const size = 16;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = skinColor;
    ctx.fillRect(0, 0, size, size);

    // Subtle hairline bang across forehead
    ctx.fillStyle = hairColor;
    ctx.fillRect(0, 0, size, 3);
    ctx.fillRect(0, 3, 2, 2);
    ctx.fillRect(size - 2, 3, 2, 2);

    // Crisp 16-bit eyes (dark navy + 1px highlight)
    ctx.fillStyle = '#16283E';
    ctx.fillRect(3, 6, 3, 4);
    ctx.fillRect(10, 6, 3, 4);
    ctx.fillStyle = '#F8FAFC';
    ctx.fillRect(3, 6, 1, 1);
    ctx.fillRect(10, 6, 1, 1);

    // Warm pixel cheek tint
    ctx.fillStyle = '#E69A8D';
    ctx.fillRect(2, 11, 2, 1);
    ctx.fillRect(12, 11, 2, 1);

    // Calm neutral expression
    ctx.fillStyle = '#8B5A4A';
    ctx.fillRect(6, 12, 4, 1);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
}

function applyRetroTextureFilter(object: THREE.Object3D): void {
  object.traverse((node) => {
    if (!(node instanceof THREE.Mesh)) return;
    node.castShadow = true;
    node.receiveShadow = true;
    const mats = Array.isArray(node.material) ? node.material : [node.material];
    for (const mat of mats) {
      if (mat && 'map' in mat && mat.map instanceof THREE.Texture) {
        mat.map.minFilter = THREE.NearestFilter;
        mat.map.magFilter = THREE.NearestFilter;
        mat.map.needsUpdate = true;
      }
    }
  });
}

function buildHairGroup(
  hairStyle: CharacterHairStyle,
  matHair: THREE.Material,
  matAccent: THREE.Material,
  geometries: THREE.BufferGeometry[],
): THREE.Group {
  const hair = new THREE.Group();
  const track = <T extends THREE.BufferGeometry>(g: T) => {
    geometries.push(g);
    return g;
  };

  // Base skull cap on back and top
  const cap = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.14, 0.42)), matHair);
  cap.position.set(0, 0.17, -0.01);
  const back = new THREE.Mesh(track(new THREE.BoxGeometry(0.41, 0.3, 0.12)), matHair);
  back.position.set(0, 0.04, -0.17);
  hair.add(cap, back);

  switch (hairStyle) {
    case 'spiky': {
      for (const sx of [-0.11, 0, 0.11]) {
        const spike = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.14, 0.14)), matHair);
        spike.position.set(sx, 0.25, 0.03);
        hair.add(spike);
      }
      break;
    }
    case 'bob': {
      const leftDrop = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.34, 0.24)), matHair);
      leftDrop.position.set(-0.21, -0.02, -0.04);
      const rightDrop = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.34, 0.24)), matHair);
      rightDrop.position.set(0.21, -0.02, -0.04);
      hair.add(leftDrop, rightDrop);
      break;
    }
    case 'beanie': {
      const beanie = new THREE.Mesh(track(new THREE.BoxGeometry(0.44, 0.18, 0.44)), matAccent);
      beanie.position.set(0, 0.2, 0);
      const pom = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.1, 0.14)), matHair);
      pom.position.set(0, 0.32, 0);
      hair.add(beanie, pom);
      break;
    }
    case 'ponytail': {
      const tail = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.28, 0.12)), matHair);
      tail.position.set(0, 0.06, -0.26);
      tail.rotation.x = 0.25;
      const band = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.05, 0.14)), matAccent);
      band.position.set(0, 0.15, -0.23);
      hair.add(tail, band);
      break;
    }
    case 'bun': {
      const bun = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.16, 0.18)), matHair);
      bun.position.set(0, 0.29, -0.08);
      hair.add(bun);
      break;
    }
    case 'cap': {
      const crown = new THREE.Mesh(track(new THREE.BoxGeometry(0.43, 0.14, 0.43)), matAccent);
      crown.position.set(0, 0.2, 0);
      const brim = new THREE.Mesh(track(new THREE.BoxGeometry(0.4, 0.04, 0.18)), matAccent);
      brim.position.set(0, 0.14, 0.24);
      hair.add(crown, brim);
      break;
    }
    case 'layered': {
      const sideL = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.26, 0.2)), matHair);
      sideL.position.set(-0.2, 0.02, -0.02);
      const sideR = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.26, 0.2)), matHair);
      sideR.position.set(0.2, 0.02, -0.02);
      hair.add(sideL, sideR);
      break;
    }
    case 'swept':
    case 'sidepart':
    case 'crop':
    default: {
      const wave = new THREE.Mesh(track(new THREE.BoxGeometry(0.38, 0.08, 0.22)), matHair);
      wave.position.set(0.02, 0.24, 0.06);
      hair.add(wave);
      break;
    }
  }
  return hair;
}

function buildAccessoryMesh(
  accessory: CharacterAccessory,
  headGroup: THREE.Group,
  pelvisGroup: THREE.Group,
  matAccent: THREE.Material,
  matDark: THREE.Material,
  geometries: THREE.BufferGeometry[],
): void {
  const track = <T extends THREE.BufferGeometry>(g: T) => {
    geometries.push(g);
    return g;
  };

  switch (accessory) {
    case 'visor': {
      const visor = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.09, 0.06)), matAccent);
      visor.position.set(0, 0.02, 0.21);
      headGroup.add(visor);
      break;
    }
    case 'glasses':
    case 'round_glasses': {
      const frame = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.1, 0.04)), matDark);
      frame.position.set(0, 0.02, 0.2);
      headGroup.add(frame);
      break;
    }
    case 'headset':
    case 'headphones': {
      const band = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.06, 0.08)), matDark);
      band.position.set(0, 0.23, 0);
      const earL = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 0.14, 0.14)), matAccent);
      earL.position.set(-0.22, 0.02, 0);
      const earR = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 0.14, 0.14)), matAccent);
      earR.position.set(0.22, 0.02, 0);
      headGroup.add(band, earL, earR);
      break;
    }
    case 'scarf': {
      const scarf = new THREE.Mesh(track(new THREE.BoxGeometry(0.44, 0.1, 0.32)), matAccent);
      scarf.position.set(0, 0.34, 0);
      pelvisGroup.add(scarf);
      break;
    }
    case 'badge':
    case 'pin': {
      const badge = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.11, 0.04)), matAccent);
      badge.position.set(0.1, 0.22, 0.14);
      pelvisGroup.add(badge);
      break;
    }
    case 'tablet': {
      const pad = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.22, 0.04)), matAccent);
      pad.position.set(-0.24, 0.12, 0.14);
      pad.rotation.y = 0.2;
      pelvisGroup.add(pad);
      break;
    }
    case 'cap_badge': {
      const pin = new THREE.Mesh(track(new THREE.BoxGeometry(0.1, 0.08, 0.05)), matDark);
      pin.position.set(0, 0.21, 0.22);
      headGroup.add(pin);
      break;
    }
  }
}

export function createCharacterAdapter(gradientMap: THREE.DataTexture) {
  const glbCache = new Map<string, Promise<GLTF>>();
  const gltfLoader = new GLTFLoader();

  const loadCachedGlb = (url: string): Promise<GLTF> => {
    const existing = glbCache.get(url);
    if (existing) return existing;
    const promise = gltfLoader.loadAsync(url);
    glbCache.set(url, promise);
    return promise;
  };

  const spawn = (
    workerId: string,
    preset: CharacterVisualPreset,
  ): CharacterVisualInstance => {
    const root = new THREE.Group();
    root.name = `WorkerChar_${workerId}`;

    const geometries: THREE.BufferGeometry[] = [];
    const materials: THREE.Material[] = [];
    const textures: THREE.Texture[] = [];

    const trackGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      geometries.push(g);
      return g;
    };
    const trackMat = <T extends THREE.Material>(m: T): T => {
      materials.push(m);
      return m;
    };

    const matSkin = trackMat(
      new THREE.MeshToonMaterial({ color: preset.skinColor, gradientMap }),
    );
    const matOutfit = trackMat(
      new THREE.MeshToonMaterial({ color: preset.outfitColor, gradientMap }),
    );
    const matPants = trackMat(
      new THREE.MeshToonMaterial({ color: preset.pantsColor, gradientMap }),
    );
    const matHair = trackMat(
      new THREE.MeshToonMaterial({ color: preset.hairColor, gradientMap }),
    );
    const matAccent = trackMat(
      new THREE.MeshToonMaterial({ color: preset.accentColor, gradientMap }),
    );
    const matDark = trackMat(
      new THREE.MeshToonMaterial({ color: '#10192A', gradientMap }),
    );

    const faceTex = createPixelFaceTexture(preset.skinColor, preset.hairColor);
    textures.push(faceTex);
    const matFace = trackMat(
      new THREE.MeshToonMaterial({ map: faceTex, color: 0xffffff, gradientMap }),
    );

    // Contact shadow disc
    const shadowMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: '#060A14',
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
      }),
    );
    const shadowDisc = new THREE.Mesh(
      trackGeo(new THREE.CircleGeometry(0.32, 8)),
      shadowMat,
    );
    shadowDisc.rotation.x = -Math.PI / 2;
    shadowDisc.position.y = 0.025;
    root.add(shadowDisc);

    // Octagonal selection & status ring
    const ringMat = trackMat(
      new THREE.MeshBasicMaterial({
        color: OFFICE_TOKENS.accent,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
      }),
    );
    const ringMesh = new THREE.Mesh(
      trackGeo(new THREE.RingGeometry(0.38, 0.48, 8)),
      ringMat,
    );
    ringMesh.rotation.x = -Math.PI / 2;
    ringMesh.position.y = 0.032;
    ringMesh.visible = false;
    root.add(ringMesh);

    // Body scale wrapper for landing squash-and-stretch without distorting shadow or ring
    const bodyScaleGroup = new THREE.Group();
    root.add(bodyScaleGroup);

    // Procedural 16-bit mini-rig (~1.24u total standing height)
    const proceduralRig = new THREE.Group();
    bodyScaleGroup.add(proceduralRig);

    const pelvisGroup = new THREE.Group();
    pelvisGroup.position.set(0, 0.46, 0);
    proceduralRig.add(pelvisGroup);

    const torso = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.4, 0.4, 0.24)),
      matOutfit,
    );
    torso.position.y = 0.2;
    torso.castShadow = true;
    pelvisGroup.add(torso);

    const stripe = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.41, 0.08, 0.25)),
      matAccent,
    );
    stripe.position.y = 0.08;
    pelvisGroup.add(stripe);

    const headGroup = new THREE.Group();
    headGroup.position.set(0, 0.57, 0);
    pelvisGroup.add(headGroup);

    const headMaterials = [
      matSkin,
      matSkin,
      matHair,
      matSkin,
      matFace, // +Z front face with crisp pixel-art face
      matHair,
    ];
    const headMesh = new THREE.Mesh(
      trackGeo(new THREE.BoxGeometry(0.38, 0.36, 0.36)),
      headMaterials,
    );
    headMesh.castShadow = true;
    headGroup.add(headMesh);

    const hairGroup = buildHairGroup(preset.hairStyle, matHair, matAccent, geometries);
    headGroup.add(hairGroup);
    buildAccessoryMesh(
      preset.accessory,
      headGroup,
      pelvisGroup,
      matAccent,
      matDark,
      geometries,
    );

    const makeLimbPivot = (
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      mat: THREE.Material,
    ) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, z);
      const limb = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, h, d)), mat);
      limb.position.y = -h / 2;
      limb.castShadow = true;
      pivot.add(limb);
      return pivot;
    };

    const leftArmPivot = makeLimbPivot(-0.27, 0.36, 0, 0.12, 0.34, 0.13, matOutfit);
    const rightArmPivot = makeLimbPivot(0.27, 0.36, 0, 0.12, 0.34, 0.13, matOutfit);
    pelvisGroup.add(leftArmPivot, rightArmPivot);

    const leftLegPivot = makeLimbPivot(-0.11, 0.44, 0, 0.14, 0.42, 0.16, matPants);
    const rightLegPivot = makeLimbPivot(0.11, 0.44, 0, 0.14, 0.42, 0.16, matPants);
    proceduralRig.add(leftLegPivot, rightLegPivot);

    // Dedicated invisible raycast proxy (visible = false hides it from RenderPixelatedPass normal override)
    const pickProxy = new THREE.Mesh(
      trackGeo(new THREE.CylinderGeometry(0.46, 0.46, 1.48, 8)),
      trackMat(new THREE.MeshBasicMaterial({ visible: false })),
    );
    pickProxy.position.y = 0.74;
    pickProxy.visible = false;
    pickProxy.userData.workerId = workerId;
    root.add(pickProxy);

    let currentAction: LogicalAction = 'idle';
    let currentSpeed = 1;
    let animElapsed = 0;
    let isSelected = false;
    let isHovered = false;
    let currentStatus: WorkerStatus = 'idle';
    let disposed = false;

    // Optional GLB + AnimationMixer support when Quaternius assets are present
    let glbModel: THREE.Object3D | null = null;
    let mixer: THREE.AnimationMixer | null = null;
    let clips: THREE.AnimationClip[] = [];
    let activeMixerAction: THREE.AnimationAction | null = null;

    const syncMixerAction = (
      action: LogicalAction,
      transitionMs: number = ANIMATION_CONFIG.defaultTransitionMs,
    ) => {
      if (!mixer || clips.length === 0) return;
      const clip = findMatchingAnimationClip(clips, action);
      if (!clip) return;
      const nextAction = mixer.clipAction(clip);
      nextAction.setEffectiveTimeScale(currentSpeed);
      if (activeMixerAction && activeMixerAction !== nextAction) {
        nextAction.reset().play();
        activeMixerAction.crossFadeTo(nextAction, transitionMs / 1000, true);
      } else if (!activeMixerAction) {
        nextAction.play();
      }
      activeMixerAction = nextAction;
    };

    if (preset.glbUrl) {
      void loadCachedGlb(preset.glbUrl)
        .then((gltf) => {
          if (disposed) return;
          const cloned = cloneSkinned(gltf.scene);
          applyRetroTextureFilter(cloned);

          cloned.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(cloned);
          const size = new THREE.Vector3();
          const center = new THREE.Vector3();
          box.getSize(size);
          box.getCenter(center);

          const height = Math.max(0.1, size.y);
          const uniformScale = 1.24 / height;
          cloned.scale.setScalar(uniformScale);
          cloned.position.set(
            -center.x * uniformScale,
            -box.min.y * uniformScale,
            -center.z * uniformScale,
          );

          glbModel = cloned;
          clips = gltf.animations;
          mixer = new THREE.AnimationMixer(cloned);
          proceduralRig.visible = false;
          bodyScaleGroup.add(cloned);
          syncMixerAction(currentAction, 120);
        })
        .catch(() => {
          // Verified fallback stays on procedural 16-bit rig
        });
    }

    const rigParts = {
      pelvisGroup,
      headGroup,
      leftArmPivot,
      rightArmPivot,
      leftLegPivot,
      rightLegPivot,
    };

    return {
      root,
      pickTargets: [pickProxy],
      playAction: (action, options) => {
        currentSpeed = options?.speed ?? 1;
        if (currentAction !== action) {
          currentAction = action;
          syncMixerAction(action, options?.transitionMs ?? ANIMATION_CONFIG.defaultTransitionMs);
        }
      },
      setTransform: (x, y, z, rotationY) => {
        root.position.set(x, y, z);
        root.rotation.y = rotationY;
        shadowDisc.position.y = 0.025 - y;
        shadowDisc.scale.setScalar(Math.max(0.45, 1 - y * 0.16));
      },
      setBodyScale: (sx, sy, sz) => {
        bodyScaleGroup.scale.set(sx, sy, sz);
      },
      setSelected: (selected) => {
        isSelected = selected;
      },
      setHovered: (hovered) => {
        isHovered = hovered;
      },
      setStatusTint: (status) => {
        currentStatus = status;
        applyStatusMaterialEffect(
          [matSkin, matOutfit, matPants, matHair, matAccent, matFace],
          status,
        );
      },
      update: (delta, opts) => {
        animElapsed += delta * currentSpeed;
        const effectiveTime = quantizeAnimationTime(animElapsed, opts.steppedRetro);

        if (mixer && glbModel) {
          if (!opts.reducedMotion) {
            mixer.update(delta * currentSpeed);
          }
        } else {
          applyCharacterAnimationPose(
            rigParts,
            currentAction,
            effectiveTime,
            opts.reducedMotion,
          );
        }

        if (root.position.y > 0.05) {
          ringMesh.visible = false;
        } else {
          applySelectionRingEffect(ringMesh, ringMat, {
            isSelected,
            isHovered,
            status: currentStatus,
            elapsedSec: animElapsed,
          });
        }
      },
      getLabelWorldPosition: (target) => {
        root.updateWorldMatrix(true, false);
        root.getWorldPosition(target);
        target.y += 1.56;
        return target;
      },
      dispose: () => {
        disposed = true;
        mixer?.stopAllAction();
        for (const g of geometries) g.dispose();
        for (const m of materials) m.dispose();
        for (const t of textures) t.dispose();
      },
    };
  };

  return { spawn };
}
