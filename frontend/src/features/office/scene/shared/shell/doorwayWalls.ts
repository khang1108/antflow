import * as THREE from 'three';
import { DOORWAY_HALF_SPAN, type CampusRoomSpec } from '../../../simulation/campusLayout';
import type { OfficeSharedPalette } from '../paletteAndTextures';
import type { ResourceTracker } from '../resourceTracker';

export function addRoomDoorwayWalls(
  hd: number,
  wallT: 0.35,
  tracker: ResourceTracker,
  wallH: 2.95,
  palette: OfficeSharedPalette,
  group: THREE.Group,
  room: CampusRoomSpec,
  hw: number,
  statusMat: THREE.MeshBasicMaterial,
) {
  // 3. Cut-away North & West walls (split around 3.6u doorways so paths never collide)
  const addNorthSegment = (segMinX: number, segMaxX: number) => {
    const segW = segMaxX - segMinX;
    if (segW <= 0.1) return;
    const cx = (segMinX + segMaxX) / 2;
    const z = -hd + wallT / 2;

    const wall = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(segW, wallH, wallT)),
      palette.matWall,
    );
    wall.position.set(cx, wallH / 2, z);
    wall.receiveShadow = true;

    const belt = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(segW + 0.04, 0.09, wallT + 0.06)),
      palette.matWallTrim,
    );
    belt.position.set(cx, 0.9, z);

    const cap = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(segW + 0.04, 0.06, wallT + 0.08)),
      palette.matWallTrim,
    );
    cap.position.set(cx, wallH + 0.02, z);

    const cove = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(segW + 0.02, 0.03, 0.06)),
      palette.matWallCove,
    );
    cove.position.set(cx, wallH - 0.03, z + wallT / 2 + 0.01);

    group.add(wall, belt, cap, cove);
  };

  if (room.doorways.north) {
    addNorthSegment(-hw, -DOORWAY_HALF_SPAN);
    addNorthSegment(DOORWAY_HALF_SPAN, hw);

    const lintel = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(DOORWAY_HALF_SPAN * 2 + 0.12, 0.24, wallT + 0.06)),
      palette.matWallTrim,
    );
    lintel.position.set(0, wallH - 0.12, -hd + wallT / 2);
    const led = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(DOORWAY_HALF_SPAN * 1.4, 0.05, wallT + 0.09)),
      statusMat,
    );
    led.position.set(0, wallH - 0.12, -hd + wallT / 2);
    const threshold = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(DOORWAY_HALF_SPAN * 1.85, 0.016, 0.2)),
      statusMat,
    );
    threshold.position.set(0, 0.01, -hd + wallT / 2);
    group.add(lintel, led, threshold);
  } else {
    addNorthSegment(-hw, hw);
  }

  const addWestSegment = (segMinZ: number, segMaxZ: number) => {
    const segD = segMaxZ - segMinZ;
    if (segD <= 0.1) return;
    const cz = (segMinZ + segMaxZ) / 2;
    const x = -hw + wallT / 2;

    const wall = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(wallT, wallH, segD)),
      palette.matWall,
    );
    wall.position.set(x, wallH / 2, cz);
    wall.receiveShadow = true;

    const belt = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(wallT + 0.06, 0.09, segD + 0.04)),
      palette.matWallTrim,
    );
    belt.position.set(x, 0.9, cz);

    const cap = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(wallT + 0.08, 0.06, segD + 0.04)),
      palette.matWallTrim,
    );
    cap.position.set(x, wallH + 0.02, cz);

    const cove = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.06, 0.03, segD + 0.02)),
      palette.matWallCove,
    );
    cove.position.set(x + wallT / 2 + 0.01, wallH - 0.03, cz);

    group.add(wall, belt, cap, cove);
  };

  if (room.doorways.west) {
    addWestSegment(-hd, -DOORWAY_HALF_SPAN);
    addWestSegment(DOORWAY_HALF_SPAN, hd);

    const lintel = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(wallT + 0.06, 0.24, DOORWAY_HALF_SPAN * 2 + 0.12)),
      palette.matWallTrim,
    );
    lintel.position.set(-hw + wallT / 2, wallH - 0.12, 0);
    const led = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(wallT + 0.09, 0.05, DOORWAY_HALF_SPAN * 1.4)),
      statusMat,
    );
    led.position.set(-hw + wallT / 2, wallH - 0.12, 0);
    const threshold = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.2, 0.016, DOORWAY_HALF_SPAN * 1.85)),
      statusMat,
    );
    threshold.position.set(-hw + wallT / 2, 0.01, 0);
    group.add(lintel, led, threshold);
  } else {
    addWestSegment(-hd, hd);
  }

  // East & South threshold bars where bridges attach
  if (room.doorways.east) {
    const threshold = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.2, 0.016, DOORWAY_HALF_SPAN * 1.85)),
      statusMat,
    );
    threshold.position.set(hw - 0.12, 0.01, 0);
    group.add(threshold);
  }
  if (room.doorways.south) {
    const threshold = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(DOORWAY_HALF_SPAN * 1.85, 0.016, 0.2)),
      statusMat,
    );
    threshold.position.set(0, 0.01, hd - 0.12);
    group.add(threshold);
  }
}
