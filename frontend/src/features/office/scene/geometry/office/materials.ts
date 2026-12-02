import * as THREE from 'three';
import { OFFICE_TOKENS } from '../../../model/tokens';
import { createPixelFloorTexture } from '../textures/floorTextures';
import { createPixelScreenTexture, createPixelWhiteboardTexture } from '../textures/screenTextures';
import { createNightWindowTexture } from '../textures/windowTexture';
import type { BuildOfficeSceneOptions } from '../buildModernTechOfficeScene';

export function createOfficeMaterials(
  gradientMap: THREE.DataTexture,
  trackTex: <T extends THREE.Texture>(t: T) => T,
  trackMat: <T extends THREE.Material>(m: T) => T,
  options: BuildOfficeSceneOptions | undefined,
) {
  // Materials
  const floorTex = trackTex(createPixelFloorTexture());
  const screenCodeTex = trackTex(createPixelScreenTexture('code'));
  const screenChartTex = trackTex(createPixelScreenTexture('chart'));
  const screenReviewTex = trackTex(createPixelScreenTexture('review'));
  const whiteboardTex = trackTex(createPixelWhiteboardTexture());
  const winTextures = [0, 1, 2].map((idx) => trackTex(createNightWindowTexture(idx)));

  const matFloor = trackMat(
    new THREE.MeshToonMaterial({ map: floorTex, color: 0xffffff, gradientMap }),
  );
  const matPlinth = trackMat(
    new THREE.MeshToonMaterial({ color: '#24252f', gradientMap }),
  );
  const matWall = trackMat(
    new THREE.MeshToonMaterial({ color: '#3e404f', gradientMap }),
  );
  const matWallTrim = trackMat(
    new THREE.MeshToonMaterial({ color: '#787a8c', gradientMap }),
  );
  const matWallCove = trackMat(
    new THREE.MeshBasicMaterial({ color: '#b4b6c4' }),
  );
  const matDeskTop = trackMat(
    new THREE.MeshToonMaterial({ color: '#505264', gradientMap }),
  );
  const matDeskPad = trackMat(
    new THREE.MeshToonMaterial({ color: '#2b2d38', gradientMap }),
  );
  const matChair = trackMat(
    new THREE.MeshToonMaterial({ color: '#393b4b', gradientMap }),
  );
  const matChairMeeting = trackMat(
    new THREE.MeshToonMaterial({ color: '#3f4152', gradientMap }),
  );
  const matFrameDark = trackMat(
    new THREE.MeshToonMaterial({ color: '#282a35', gradientMap }),
  );
  const matCounterTop = trackMat(
    new THREE.MeshToonMaterial({ color: '#393b4b', gradientMap }),
  );
  const matBorderTrim = trackMat(
    new THREE.MeshToonMaterial({ color: '#64667a', gradientMap }),
  );
  const matMonitorBody = trackMat(
    new THREE.MeshToonMaterial({ color: '#252630', gradientMap }),
  );
  const matPlanter = trackMat(
    new THREE.MeshToonMaterial({ color: '#323442', gradientMap }),
  );
  const matFoliage = trackMat(
    new THREE.MeshToonMaterial({ color: '#1f7a5c', gradientMap }),
  );
  const matNeonAccent = trackMat(
    new THREE.MeshBasicMaterial({ color: options?.accentColor ?? OFFICE_TOKENS.accent }),
  );
  const matSuccessBar = trackMat(
    new THREE.MeshBasicMaterial({ color: OFFICE_TOKENS.success }),
  );
  const matLampShade = trackMat(
    new THREE.MeshBasicMaterial({ color: '#fef3c7' }),
  );
  const matGlass = trackMat(
    new THREE.MeshToonMaterial({
      color: '#f4f4f5',
      gradientMap,
      transparent: true,
      opacity: 0.26,
    }),
  );
  const matScreenCode = trackMat(new THREE.MeshBasicMaterial({ map: screenCodeTex }));
  const matScreenChart = trackMat(new THREE.MeshBasicMaterial({ map: screenChartTex }));
  const matScreenReview = trackMat(new THREE.MeshBasicMaterial({ map: screenReviewTex }));
  const matWhiteboard = trackMat(new THREE.MeshBasicMaterial({ map: whiteboardTex }));

  return {
    matFloor,
    matPlinth,
    matWall,
    matWallTrim,
    matWallCove,
    matMonitorBody,
    winTextures,
    matScreenChart,
    matFrameDark,
    matLampShade,
    matBorderTrim,
    matChairMeeting,
    matChair,
    matDeskTop,
    matDeskPad,
    matScreenCode,
    matNeonAccent,
    matGlass,
    matSuccessBar,
    matWhiteboard,
    matScreenReview,
    matCounterTop,
    matPlanter,
    matFoliage,
  };
}
