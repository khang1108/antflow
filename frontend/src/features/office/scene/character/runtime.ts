import type { ProceduralRig } from './proceduralRig';
import type { CharacterEffects } from './effects';
import { updateCharacterAnimation } from './animation';
import { prepareCharacterGlb } from './glbModel';
import { applyCharacterMaterialAppearance } from './materialAppearance';
import * as THREE from 'three';
import { type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { ANIMATION_CONFIG, findMatchingAnimationClip } from '../../behavior';
import { type CharacterVisualPreset } from '../../model/tokens';
import type { LogicalAction, WorkerStatus } from '../../model/types';
import type { CharacterVisualInstance } from './types';

export function createCharacterRuntime(
  bodyMaterials: THREE.MeshToonMaterial[],
  effects: CharacterEffects,
  preset: CharacterVisualPreset,
  loadCachedGlb: (url: string) => Promise<GLTF>,
  castShadows: boolean,
  rig: ProceduralRig,
  root: THREE.Group,
  pickProxy: THREE.Mesh<THREE.CylinderGeometry, THREE.MeshBasicMaterial>,
  geometries: THREE.BufferGeometry[],
  materials: THREE.Material[],
  textures: THREE.Texture[],
): CharacterVisualInstance {
  let currentAction: LogicalAction = 'idle';
  let currentSpeed = 1;
  let animElapsed = 0;
  let isSelected = false;
  let isHovered = false;
  let currentStatus: WorkerStatus = 'idle';
  let isHologram = false;
  let holoAccentHex = '#38bdf8';
  let disposed = false;

  // Optional GLB + AnimationMixer support when Quaternius assets are present
  let glbModel: THREE.Object3D | null = null;
  let mixer: THREE.AnimationMixer | null = null;
  let clips: THREE.AnimationClip[] = [];
  let activeMixerAction: THREE.AnimationAction | null = null;
  const glbMaterials: THREE.Material[] = [];

  const syncMaterialAppearance = () => {
    applyCharacterMaterialAppearance(
      bodyMaterials,
      glbMaterials,
      isHologram,
      effects.holoBaseMat,
      holoAccentHex,
      effects.holoOrbitMat,
      effects.holoBaseRing,
      effects.holoOrbitHalo,
      effects.shadowMat,
      effects.bodyScaleGroup,
      currentStatus,
    );
  };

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
        const { cloned } = prepareCharacterGlb(gltf, castShadows, glbMaterials);

        glbModel = cloned;
        clips = gltf.animations;
        mixer = new THREE.AnimationMixer(cloned);
        rig.proceduralRig.visible = false;
        effects.bodyScaleGroup.add(cloned);
        syncMixerAction(currentAction, 120);
        syncMaterialAppearance();
      })
      .catch(() => {
        // Verified fallback stays on procedural 16-bit rig
      });
  }

  const rigParts = {
    pelvisGroup: rig.pelvisGroup,
    headGroup: rig.headGroup,
    leftArmPivot: rig.leftArmPivot,
    rightArmPivot: rig.rightArmPivot,
    leftLegPivot: rig.leftLegPivot,
    rightLegPivot: rig.rightLegPivot,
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
      effects.shadowDisc.position.y = 0.025;
      effects.shadowDisc.scale.setScalar(1);
    },
    setBodyScale: (sx, sy, sz) => {
      effects.bodyScaleGroup.scale.set(sx, sy, sz);
    },
    setSelected: (selected) => {
      isSelected = selected;
    },
    setHovered: (hovered) => {
      isHovered = hovered;
    },
    setStatusTint: (status) => {
      currentStatus = status;
      syncMaterialAppearance();
    },
    setHologramMode: (enabled, accentHex) => {
      isHologram = enabled;
      if (accentHex) {
        holoAccentHex = accentHex;
      }
      syncMaterialAppearance();
    },
    update: (delta, opts) => {
      animElapsed += delta * currentSpeed;
      updateCharacterAnimation(
        animElapsed,
        opts,
        mixer,
        glbModel,
        delta,
        currentSpeed,
        rigParts,
        currentAction,
        isHologram,
        effects,
        isSelected,
        isHovered,
        currentStatus,
      );

    },
    getLabelWorldPosition: (target) => {
      root.updateWorldMatrix(true, false);
      root.getWorldPosition(target);
      target.y += isHologram ? 1.66 : 1.56;
      return target;
    },
    dispose: () => {
      disposed = true;
      isHologram = false;
      syncMaterialAppearance();
      mixer?.stopAllAction();
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
      for (const t of textures) t.dispose();
      root.clear();
    },
  };
}
