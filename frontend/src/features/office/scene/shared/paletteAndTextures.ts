import * as THREE from 'three';
import type { ResourceTracker } from './resourceTracker';
import { createSlateFloorTexture, createLoungeFloorTexture } from './textures/floorTextures';
import { createScreenTexture } from './textures/screenTexture';
import { createWhiteboardTexture, createWindowSkylineTexture } from './textures/wallTextures';
export {
  createGroundGridTexture,
  createSlateFloorTexture,
  createLoungeFloorTexture,
} from './textures/floorTextures';
export { createScreenTexture } from './textures/screenTexture';
export { createWhiteboardTexture, createWindowSkylineTexture } from './textures/wallTextures';

export const CAMPUS_BACKGROUND = '#0d0d12';

export interface OfficeSharedPalette {
  matPlinth: THREE.MeshToonMaterial;
  matPedestalTop: THREE.MeshToonMaterial;
  matPedestalSide: THREE.MeshToonMaterial;
  matWall: THREE.MeshToonMaterial;
  matWallTrim: THREE.MeshToonMaterial;
  matWallCove: THREE.MeshBasicMaterial;
  matDeskTop: THREE.MeshToonMaterial;
  matDeskPad: THREE.MeshToonMaterial;
  matChair: THREE.MeshToonMaterial;
  matChairWarm: THREE.MeshToonMaterial;
  matSofa: THREE.MeshToonMaterial;
  matSofaCushion: THREE.MeshToonMaterial;
  matFrameDark: THREE.MeshToonMaterial;
  matMonitorBody: THREE.MeshToonMaterial;
  matPlanter: THREE.MeshToonMaterial;
  matFoliage: THREE.MeshToonMaterial;
  matContainerSky: THREE.MeshToonMaterial;
  matContainerEmerald: THREE.MeshToonMaterial;
  matPingPongTop: THREE.MeshToonMaterial;
  matLampShade: THREE.MeshBasicMaterial;
  matSky: THREE.MeshBasicMaterial;
  matEmerald: THREE.MeshBasicMaterial;
  matAmber: THREE.MeshBasicMaterial;
  matRose: THREE.MeshBasicMaterial;
  matTeal: THREE.MeshBasicMaterial;
  matPlatinum: THREE.MeshBasicMaterial;
  matGlass: THREE.MeshToonMaterial;
  matShieldGlass: THREE.MeshBasicMaterial;
  matHoloGlass: THREE.MeshBasicMaterial;
  matFloorSlate: THREE.MeshToonMaterial;
  matFloorLounge: THREE.MeshToonMaterial;
  matScreenCode: THREE.MeshBasicMaterial;
  matScreenDiff: THREE.MeshBasicMaterial;
  matScreenRadar: THREE.MeshBasicMaterial;
  matScreenKanban: THREE.MeshBasicMaterial;
  matScreenDocker: THREE.MeshBasicMaterial;
  matScreenScoreboard: THREE.MeshBasicMaterial;
  matScreenPrLaunch: THREE.MeshBasicMaterial;
  matScreenArcade: THREE.MeshBasicMaterial;
  matWhiteboard: THREE.MeshBasicMaterial;
  matWindows: THREE.MeshBasicMaterial[];
}

export function createOfficeSharedPalette(
  gradientMap: THREE.DataTexture,
  tracker: ResourceTracker,
): OfficeSharedPalette {
  const toon = (color: string, extra?: THREE.MeshToonMaterialParameters) =>
    tracker.trackMat(new THREE.MeshToonMaterial({ color, gradientMap, ...extra }));
  const basic = (color: string, extra?: THREE.MeshBasicMaterialParameters) =>
    tracker.trackMat(new THREE.MeshBasicMaterial({ color, ...extra }));

  const floorSlateTex = tracker.trackTex(createSlateFloorTexture(8, 6));
  const floorLoungeTex = tracker.trackTex(createLoungeFloorTexture(8, 6));

  return {
    matPlinth: toon('#1d1e27'),
    matPedestalTop: toon('#272834'),
    matPedestalSide: toon('#1c1d26'),
    matWall: toon('#3b3d4c'),
    matWallTrim: toon('#787a8c'),
    matWallCove: basic('#b4b6c4'),
    matDeskTop: toon('#505264'),
    matDeskPad: toon('#292b36'),
    matChair: toon('#393b4b'),
    matChairWarm: toon('#4b4244'),
    matSofa: toon('#424556'),
    matSofaCushion: toon('#56596e'),
    matFrameDark: toon('#262834'),
    matMonitorBody: toon('#23242e'),
    matPlanter: toon('#323442'),
    matFoliage: toon('#1f7a5c'),
    matContainerSky: toon('#234e6b'),
    matContainerEmerald: toon('#1d5444'),
    matPingPongTop: toon('#215748'),
    matLampShade: basic('#fef3c7'),
    matSky: basic('#38bdf8'),
    matEmerald: basic('#34d399'),
    matAmber: basic('#fbbf24'),
    matRose: basic('#fb7185'),
    matTeal: basic('#2dd4bf'),
    matPlatinum: basic('#e4e4e7'),
    matGlass: toon('#f4f4f5', { transparent: true, opacity: 0.25 }),
    matShieldGlass: basic('#fbbf24', { transparent: true, opacity: 0.24, side: THREE.DoubleSide }),
    matHoloGlass: basic('#38bdf8', { transparent: true, opacity: 0.24, side: THREE.DoubleSide }),
    matFloorSlate: tracker.trackMat(
      new THREE.MeshToonMaterial({ map: floorSlateTex, color: 0xffffff, gradientMap }),
    ),
    matFloorLounge: tracker.trackMat(
      new THREE.MeshToonMaterial({ map: floorLoungeTex, color: 0xffffff, gradientMap }),
    ),
    matScreenCode: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createScreenTexture('code')) }),
    ),
    matScreenDiff: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createScreenTexture('diff')) }),
    ),
    matScreenRadar: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createScreenTexture('radar')) }),
    ),
    matScreenKanban: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createScreenTexture('kanban')) }),
    ),
    matScreenDocker: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createScreenTexture('docker')) }),
    ),
    matScreenScoreboard: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createScreenTexture('scoreboard')) }),
    ),
    matScreenPrLaunch: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createScreenTexture('pr_launch')) }),
    ),
    matScreenArcade: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createScreenTexture('arcade')) }),
    ),
    matWhiteboard: tracker.trackMat(
      new THREE.MeshBasicMaterial({ map: tracker.trackTex(createWhiteboardTexture()) }),
    ),
    matWindows: [0, 1, 2].map((idx) =>
      tracker.trackMat(
        new THREE.MeshBasicMaterial({
          map: tracker.trackTex(createWindowSkylineTexture(idx)),
        }),
      ),
    ),
  };
}
