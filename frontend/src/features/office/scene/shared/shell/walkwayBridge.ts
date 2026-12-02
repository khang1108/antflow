import * as THREE from 'three';
import { type CampusBridgeSpec } from '../../../simulation/campusLayout';
import type { OfficeSharedPalette } from '../paletteAndTextures';
import type { ResourceTracker } from '../resourceTracker';

export function buildCampusWalkwayBridge(
  bridge: CampusBridgeSpec,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
): THREE.Group {
  const group = new THREE.Group();
  group.name = `Bridge_${bridge.id}`;

  const cx = (bridge.x1 + bridge.x2) / 2;
  const cz = (bridge.z1 + bridge.z2) / 2;
  const len = Math.hypot(bridge.x2 - bridge.x1, bridge.z2 - bridge.z1);

  const deckW = bridge.orientation === 'horizontal' ? len + 0.2 : bridge.width;
  const deckD = bridge.orientation === 'horizontal' ? bridge.width : len + 0.2;

  const deck = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(deckW, 0.26, deckD)),
    palette.matPedestalTop,
  );
  deck.position.set(cx, -0.14, cz);
  deck.receiveShadow = true;
  deck.castShadow = true;
  group.add(deck);

  const sub = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(deckW + 0.3, 0.18, deckD + 0.3)),
    palette.matPedestalSide,
  );
  sub.position.set(cx, -0.34, cz);
  group.add(sub);

  // Subtle side curb rails leaving inner 3.0u clear for walking
  if (bridge.orientation === 'horizontal') {
    const railGeo = tracker.trackGeo(new THREE.BoxGeometry(len, 0.12, 0.16));
    for (const offsetZ of [-bridge.width / 2 + 0.08, bridge.width / 2 - 0.08]) {
      const rail = new THREE.Mesh(railGeo, palette.matWallTrim);
      rail.position.set(cx, 0.05, cz + offsetZ);
      group.add(rail);
    }
    const strip = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(len, 0.012, 0.18)),
      palette.matDeskPad,
    );
    strip.position.set(cx, 0.0, cz);
    group.add(strip);
  } else {
    const railGeo = tracker.trackGeo(new THREE.BoxGeometry(0.16, 0.12, len));
    for (const offsetX of [-bridge.width / 2 + 0.08, bridge.width / 2 - 0.08]) {
      const rail = new THREE.Mesh(railGeo, palette.matWallTrim);
      rail.position.set(cx + offsetX, 0.05, cz);
      group.add(rail);
    }
    const strip = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.18, 0.012, len)),
      palette.matDeskPad,
    );
    strip.position.set(cx, 0.0, cz);
    group.add(strip);
  }

  return group;
}
