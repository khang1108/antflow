import * as THREE from 'three';
import type { OfficeSharedPalette } from '../paletteAndTextures';
import type { ResourceTracker } from '../resourceTracker';

/** Standard office / briefing / operator chair with seat top at y = 0.34u to match Chibi sit/work pose. */
export function addOfficeChair(
  parent: THREE.Object3D,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  x: number,
  z: number,
  rotationY: number,
  warm = false,
): THREE.Group {
  const chair = new THREE.Group();
  chair.position.set(x, 0, z);
  chair.rotation.y = rotationY;

  const base = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.78, 0.07, 0.78)),
    palette.matFrameDark,
  );
  base.position.y = 0.035;

  const pole = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.14, 0.34, 0.14)),
    palette.matWallTrim,
  );
  pole.position.y = 0.2;

  const seatMat = warm ? palette.matChairWarm : palette.matChair;
  const seat = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.92, 0.11, 0.86)),
    seatMat,
  );
  seat.position.y = 0.4;
  seat.castShadow = true;

  const back = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.86, 0.76, 0.11)),
    seatMat,
  );
  back.position.set(0, 0.82, -0.37);
  back.castShadow = true;

  const armGeo = tracker.trackGeo(new THREE.BoxGeometry(0.11, 0.26, 0.6));
  const armL = new THREE.Mesh(armGeo, palette.matFrameDark);
  armL.position.set(-0.46, 0.58, -0.02);
  const armR = new THREE.Mesh(armGeo, palette.matFrameDark);
  armR.position.set(0.46, 0.58, -0.02);

  chair.add(base, pole, seat, back, armL, armR);
  parent.add(chair);
  return chair;
}
