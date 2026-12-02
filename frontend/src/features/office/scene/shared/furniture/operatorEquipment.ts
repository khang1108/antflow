import * as THREE from 'three';
import type { OfficeSharedPalette } from '../paletteAndTextures';
import type { ResourceTracker } from '../resourceTracker';

export function addOperatorFloorPad(
  parent: THREE.Object3D,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  x: number,
  z: number,
  accentMat: THREE.Material,
  radius = 0.72,
): void {
  const r = radius * 1.48;
  const border = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(r, r + 0.05, 0.018, 8)),
    accentMat,
  );
  border.position.set(x, 0.009, z);

  const inner = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(r - 0.1, r - 0.08, 0.022, 8)),
    palette.matDeskPad,
  );
  inner.position.set(x, 0.011, z);
  inner.receiveShadow = true;
  parent.add(border, inner);
}

export function addServerRackUnit(
  parent: THREE.Object3D,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  x: number,
  z: number,
  rotationY = 0,
  ledAlt = false,
): THREE.Group {
  const rack = new THREE.Group();
  rack.position.set(x, 0, z);
  rack.rotation.y = rotationY;

  const body = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.3, 2.52, 1.36)),
    palette.matFrameDark,
  );
  body.position.y = 1.26;
  body.castShadow = true;

  const door = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.14, 2.24, 0.08)),
    palette.matMonitorBody,
  );
  door.position.set(0, 1.26, 0.67);

  for (let i = 0; i < 5; i++) {
    const mat =
      (i + (ledAlt ? 1 : 0)) % 3 === 0
        ? palette.matAmber
        : (i + (ledAlt ? 1 : 0)) % 2 === 0
          ? palette.matSky
          : palette.matEmerald;
    const led = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.82, 0.075, 0.035)),
      mat,
    );
    led.position.set(0, 0.46 + i * 0.4, 0.72);
    rack.add(led);
  }

  rack.add(body, door);
  parent.add(rack);
  return rack;
}
