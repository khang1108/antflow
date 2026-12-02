import * as THREE from 'three';
import { type CharacterVisualPreset } from '../../model/tokens';
import { createPixelFaceTexture } from './pixelFace';

export function createCharacterMaterials(
  trackMat: <T extends THREE.Material>(m: T) => T,
  preset: CharacterVisualPreset,
  gradientMap: THREE.DataTexture,
  textures: THREE.Texture[],
) {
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
    new THREE.MeshToonMaterial({ color: '#18181b', gradientMap }),
  );

  const faceTex = createPixelFaceTexture(preset.skinColor, preset.hairColor);
  textures.push(faceTex);
  const matFace = trackMat(
    new THREE.MeshToonMaterial({ map: faceTex, color: 0xffffff, gradientMap }),
  );

  const bodyMaterials: THREE.MeshToonMaterial[] = [
    matSkin,
    matOutfit,
    matPants,
    matHair,
    matAccent,
    matDark,
    matFace,
  ];

  return { matOutfit, matAccent, matSkin, matHair, matFace, matDark, matPants, bodyMaterials };
}
