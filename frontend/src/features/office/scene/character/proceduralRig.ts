import * as THREE from 'three';
import { type CharacterVisualPreset } from '../../model/tokens';
import { buildHairGroup } from './hair';
import { buildAccessoryMesh } from './accessories';

export function buildProceduralRig(
  bodyScaleGroup: THREE.Group,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matOutfit: THREE.MeshToonMaterial,
  castShadows: boolean,
  matAccent: THREE.MeshToonMaterial,
  matSkin: THREE.MeshToonMaterial,
  matHair: THREE.MeshToonMaterial,
  matFace: THREE.MeshToonMaterial,
  preset: CharacterVisualPreset,
  geometries: THREE.BufferGeometry[],
  matDark: THREE.MeshToonMaterial,
  matPants: THREE.MeshToonMaterial,
) {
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
  torso.castShadow = castShadows;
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
  headMesh.castShadow = castShadows;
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
    limb.castShadow = castShadows;
    pivot.add(limb);
    return pivot;
  };

  const leftArmPivot = makeLimbPivot(-0.27, 0.36, 0, 0.12, 0.34, 0.13, matOutfit);
  const rightArmPivot = makeLimbPivot(0.27, 0.36, 0, 0.12, 0.34, 0.13, matOutfit);
  pelvisGroup.add(leftArmPivot, rightArmPivot);

  const leftLegPivot = makeLimbPivot(-0.11, 0.44, 0, 0.14, 0.42, 0.16, matPants);
  const rightLegPivot = makeLimbPivot(0.11, 0.44, 0, 0.14, 0.42, 0.16, matPants);
  proceduralRig.add(leftLegPivot, rightLegPivot);

  return {
    proceduralRig,
    pelvisGroup,
    headGroup,
    leftArmPivot,
    rightArmPivot,
    leftLegPivot,
    rightLegPivot,
  };
}

export type ProceduralRig = ReturnType<typeof buildProceduralRig>;
