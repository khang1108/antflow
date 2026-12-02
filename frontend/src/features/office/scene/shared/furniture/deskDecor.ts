import * as THREE from 'three';
import type { OfficeSharedPalette } from '../paletteAndTextures';
import type { ResourceTracker } from '../resourceTracker';

export function addDeskLamp(
  parent: THREE.Object3D,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  x: number,
  y: number,
  z: number,
): void {
  const stem = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.1, 0.44, 0.1)),
    palette.matFrameDark,
  );
  stem.position.set(x, y + 0.22, z);
  const shade = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.4, 0.18, 0.4)),
    palette.matLampShade,
  );
  shade.position.set(x, y + 0.46, z);
  parent.add(stem, shade);
}

export function addPlanter(
  parent: THREE.Object3D,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  x: number,
  z: number,
  scale = 1,
): void {
  const s = scale * 1.62;
  const pot = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.52 * s, 0.44 * s, 0.52 * s)),
    palette.matPlanter,
  );
  pot.position.set(x, 0.22 * s, z);
  pot.castShadow = true;

  const leaf1 = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.66 * s, 0.48 * s, 0.66 * s)),
    palette.matFoliage,
  );
  leaf1.position.set(x, 0.68 * s, z);
  leaf1.castShadow = true;

  const leaf2 = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.44 * s, 0.36 * s, 0.44 * s)),
    palette.matFoliage,
  );
  leaf2.position.set(x, 1.05 * s, z);

  parent.add(pot, leaf1, leaf2);
}

export function addWallScreen(
  parent: THREE.Object3D,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  screenMat: THREE.Material,
  rotationY = 0,
): THREE.Group {
  const w = width * 1.32;
  const h = Math.min(height * 1.36, 1.88);
  const group = new THREE.Group();
  group.position.set(x, Math.min(y + 0.14, 1.88), z);
  group.rotation.y = rotationY;

  const bezel = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(w + 0.32, h + 0.3, 0.16)),
    palette.matMonitorBody,
  );
  bezel.castShadow = true;

  const screen = new THREE.Mesh(
    tracker.trackGeo(new THREE.PlaneGeometry(w, h)),
    screenMat,
  );
  screen.position.z = 0.086;

  group.add(bezel, screen);
  parent.add(group);
  return group;
}
