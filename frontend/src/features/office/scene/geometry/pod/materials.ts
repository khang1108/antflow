import * as THREE from 'three';
import { createPodFloorTexture } from '../textures/floorTextures';
import { createPodDiagnosticsTexture } from '../textures/podDiagnosticsTexture';
import { createWorktreeDiffTexture, createCanaryGateTexture } from '../textures/podReviewTextures';
import type { BuildServicePodOptions } from '../buildServicePodScene';

export function createPodMaterials(
  options: BuildServicePodOptions | undefined,
  trackTex: <T extends THREE.Texture>(t: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  gradientMap: THREE.DataTexture,
) {
  const languageAccent =
    options?.language === 'node_ts'
      ? '#34d399'
      : options?.language === 'python'
        ? '#fbbf24'
        : '#38bdf8';

  const statusAccent =
    options?.status === 'negotiating'
      ? '#fbbf24'
      : options?.status === 'active'
        ? '#34d399'
        : '#717386';

  const podFloorTex = trackTex(createPodFloorTexture());
  const diagTex = trackTex(createPodDiagnosticsTexture(languageAccent, statusAccent));
  const worktreeDiffTex = trackTex(createWorktreeDiffTexture());
  const canaryGateTex = trackTex(createCanaryGateTexture());

  const matFloor = trackMat(
    new THREE.MeshToonMaterial({ map: podFloorTex, color: 0xffffff, gradientMap }),
  );
  const matPlinth = trackMat(
    new THREE.MeshToonMaterial({ color: '#24252f', gradientMap }),
  );
  const matWall = trackMat(
    new THREE.MeshToonMaterial({ color: '#3b3d4c', gradientMap }),
  );
  const matTrim = trackMat(
    new THREE.MeshToonMaterial({ color: '#787a8c', gradientMap }),
  );
  const matChassis = trackMat(
    new THREE.MeshToonMaterial({ color: '#393b4a', gradientMap }),
  );
  const matHardware = trackMat(
    new THREE.MeshToonMaterial({ color: '#505264', gradientMap }),
  );
  const matCharcoalChair = trackMat(
    new THREE.MeshToonMaterial({ color: '#3f4152', gradientMap }),
  );
  const matDarkBezel = trackMat(
    new THREE.MeshToonMaterial({ color: '#252630', gradientMap }),
  );
  const matPadSurface = trackMat(
    new THREE.MeshToonMaterial({
      color: '#2b2d39',
      gradientMap,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    }),
  );
  const matTraceLine = trackMat(
    new THREE.MeshBasicMaterial({ color: '#56586b' }),
  );
  const matSky = trackMat(new THREE.MeshBasicMaterial({ color: '#38bdf8' }));
  const matEmerald = trackMat(new THREE.MeshBasicMaterial({ color: '#34d399' }));
  const matAmber = trackMat(new THREE.MeshBasicMaterial({ color: '#fbbf24' }));
  const matRose = trackMat(new THREE.MeshBasicMaterial({ color: '#fb7185' }));
  const matPlatinum = trackMat(new THREE.MeshBasicMaterial({ color: '#b4b6c4' }));
  const matStatusStrip = trackMat(new THREE.MeshBasicMaterial({ color: statusAccent }));
  const matLangStrip = trackMat(new THREE.MeshBasicMaterial({ color: languageAccent }));
  const matHoloGlass = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
    }),
  );
  const matShieldGlass = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#fbbf24',
      transparent: true,
      opacity: 0.26,
      side: THREE.DoubleSide,
    }),
  );
  const matDiagScreen = trackMat(new THREE.MeshBasicMaterial({ map: diagTex }));
  const matDiffScreen = trackMat(new THREE.MeshBasicMaterial({ map: worktreeDiffTex }));
  const matCanaryScreen = trackMat(new THREE.MeshBasicMaterial({ map: canaryGateTex }));

  return {
    matFloor,
    matPlinth,
    matWall,
    matTrim,
    matPlatinum,
    matLangStrip,
    matStatusStrip,
    matDarkBezel,
    matDiagScreen,
    matTraceLine,
    matPadSurface,
    matChassis,
    matCharcoalChair,
    matHardware,
    matSky,
    matHoloGlass,
    matEmerald,
    matAmber,
    matRose,
    matDiffScreen,
    matShieldGlass,
    matCanaryScreen,
  };
}
