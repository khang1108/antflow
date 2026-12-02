import * as THREE from 'three';
import { OFFICE_ANCHORS_BY_ID } from '../../../simulation/floorPlan';

export function addOfficeMeetingRoom(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matFrameDark: THREE.MeshToonMaterial,
  matGlass: THREE.MeshToonMaterial,
  matBorderTrim: THREE.MeshToonMaterial,
  root: THREE.Group,
  matSuccessBar: THREE.MeshBasicMaterial,
  matDeskTop: THREE.MeshToonMaterial,
  matNeonAccent: THREE.MeshBasicMaterial,
  buildChair: (x: number, z: number, rotationY: number, isMeeting?: boolean) => void,
) {
  // 5. Meeting Room smoked glass partitions, concise doorway status bar, table & 10 chairs
  const addGlassSegment = (minX: number, maxX: number, minZ: number, maxZ: number) => {
    const w = maxX - minX;
    const d = maxZ - minZ;
    const cx = (minX + maxX) / 2;
    const cz = (minZ + maxZ) / 2;

    const frameBottom = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.14, d)), matFrameDark);
    frameBottom.position.set(cx, 0.07, cz);
    const glass = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 1.45, d)), matGlass);
    glass.position.set(cx, 0.86, cz);
    const cap = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(w, 0.07, d)), matBorderTrim);
    cap.position.set(cx, 1.62, cz);

    root.add(frameBottom, glass, cap);
  };

  addGlassSegment(3.15, 3.3, -8.4, -4.65);
  addGlassSegment(3.15, 3.3, -1.55, 1.25);
  addGlassSegment(3.15, 5.95, 1.15, 1.3);
  addGlassSegment(9.05, 12.15, 1.15, 1.3);

  // Concise doorway status bar spanning the south Meeting Room threshold
  const doorwayLintel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.1, 0.08, 0.16)),
    matBorderTrim,
  );
  doorwayLintel.position.set(7.5, 1.62, 1.225);
  const doorwayStatusLed = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(2.1, 0.028, 0.18)),
    matSuccessBar,
  );
  doorwayStatusLed.position.set(7.5, 1.62, 1.225);
  const doorwayThreshold = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.0, 0.012, 0.12)),
    matBorderTrim,
  );
  doorwayThreshold.position.set(7.5, 0.008, 1.225);
  root.add(doorwayLintel, doorwayStatusLed, doorwayThreshold);

  const confTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.9, 0.1, 4.5)), matDeskTop);
  confTop.position.set(7.5, 0.72, -3.5);
  confTop.castShadow = true;
  confTop.receiveShadow = true;
  const confStrip = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.45, 0.02, 3.8)), matNeonAccent);
  confStrip.position.set(7.5, 0.78, -3.5);
  const confLeg1 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.4, 0.67, 0.35)), matFrameDark);
  confLeg1.position.set(7.5, 0.335, -4.7);
  const confLeg2 = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.4, 0.67, 0.35)), matFrameDark);
  confLeg2.position.set(7.5, 0.335, -2.3);
  root.add(confTop, confStrip, confLeg1, confLeg2);

  for (let i = 1; i <= 10; i++) {
    const mAnchor = OFFICE_ANCHORS_BY_ID.get(`meeting-${String(i).padStart(2, '0')}`);
    if (mAnchor) {
      buildChair(mAnchor.position.x, mAnchor.position.z, mAnchor.rotationY, true);
    }
  }
}
