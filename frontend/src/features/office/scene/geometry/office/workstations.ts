import * as THREE from 'three';
import { OFFICE_ANCHORS_BY_ID, WORKSTATION_PAIRS } from '../../../simulation/floorPlan';

export function buildOfficeWorkstations(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matFrameDark: THREE.MeshToonMaterial,
  matLampShade: THREE.MeshBasicMaterial,
  matBorderTrim: THREE.MeshToonMaterial,
  matChairMeeting: THREE.MeshToonMaterial,
  matChair: THREE.MeshToonMaterial,
  root: THREE.Group,
  matDeskTop: THREE.MeshToonMaterial,
  matDeskPad: THREE.MeshToonMaterial,
  matMonitorBody: THREE.MeshToonMaterial,
  matScreenCode: THREE.MeshBasicMaterial,
  matNeonAccent: THREE.MeshBasicMaterial,
) {
  // 4. Shared Workstation Furniture Geometries (10 desks + 10 chairs)
  const deskTopGeo = trackGeo(new THREE.BoxGeometry(1.75, 0.08, 0.88));
  const deskLegGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.7, 0.78));
  const deskPadGeo = trackGeo(new THREE.BoxGeometry(1.1, 0.015, 0.44));
  const keyboardGeo = trackGeo(new THREE.BoxGeometry(0.48, 0.025, 0.16));
  const monitorStandGeo = trackGeo(new THREE.BoxGeometry(0.12, 0.14, 0.1));
  const monitorBezelGeo = trackGeo(new THREE.BoxGeometry(0.68, 0.42, 0.05));
  const monitorScreenGeo = trackGeo(new THREE.PlaneGeometry(0.6, 0.34));
  const mugGeo = trackGeo(new THREE.BoxGeometry(0.11, 0.13, 0.11));

  const lampStemGeo = trackGeo(new THREE.BoxGeometry(0.06, 0.28, 0.06));
  const lampShadeGeo = trackGeo(new THREE.BoxGeometry(0.22, 0.12, 0.22));

  const addDeskLamp = (parent: THREE.Object3D, x: number, y: number, z: number) => {
    const stem = new THREE.Mesh(lampStemGeo, matFrameDark);
    stem.position.set(x, y + 0.14, z);
    const shade = new THREE.Mesh(lampShadeGeo, matLampShade);
    shade.position.set(x, y + 0.3, z);
    parent.add(stem, shade);
  };

  const chairBaseGeo = trackGeo(new THREE.BoxGeometry(0.38, 0.06, 0.38));
  const chairPoleGeo = trackGeo(new THREE.BoxGeometry(0.08, 0.28, 0.08));
  const chairSeatGeo = trackGeo(new THREE.BoxGeometry(0.5, 0.07, 0.48));
  const chairBackGeo = trackGeo(new THREE.BoxGeometry(0.46, 0.48, 0.07));

  const buildChair = (x: number, z: number, rotationY: number, isMeeting = false) => {
    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.rotation.y = rotationY;

    const base = new THREE.Mesh(chairBaseGeo, matFrameDark);
    base.position.y = 0.03;
    const pole = new THREE.Mesh(chairPoleGeo, matBorderTrim);
    pole.position.y = 0.18;
    const seatMat = isMeeting ? matChairMeeting : matChair;
    const seat = new THREE.Mesh(chairSeatGeo, seatMat);
    seat.position.y = 0.34;
    seat.castShadow = true;
    const back = new THREE.Mesh(chairBackGeo, seatMat);
    back.position.set(0, 0.61, -0.21);
    back.castShadow = true;

    group.add(base, pole, seat, back);
    root.add(group);
  };

  WORKSTATION_PAIRS.forEach((pair, idx) => {
    const deskAnchor = OFFICE_ANCHORS_BY_ID.get(pair.deskAnchorId);
    const seatAnchor = OFFICE_ANCHORS_BY_ID.get(pair.seatAnchorId);
    if (!deskAnchor || !seatAnchor) return;

    const dx = deskAnchor.position.x;
    const dz = deskAnchor.position.z;

    const deskGroup = new THREE.Group();
    deskGroup.position.set(dx, 0, dz);

    const top = new THREE.Mesh(deskTopGeo, matDeskTop);
    top.position.y = 0.72;
    top.castShadow = true;
    top.receiveShadow = true;

    const legL = new THREE.Mesh(deskLegGeo, matFrameDark);
    legL.position.set(-0.78, 0.35, 0);
    legL.castShadow = true;
    const legR = new THREE.Mesh(deskLegGeo, matFrameDark);
    legR.position.set(0.78, 0.35, 0);
    legR.castShadow = true;

    const pad = new THREE.Mesh(deskPadGeo, matDeskPad);
    pad.position.set(-0.08, 0.768, -0.1);

    const keyboard = new THREE.Mesh(keyboardGeo, matMonitorBody);
    keyboard.position.set(-0.08, 0.785, -0.14);

    // Offset glowing pixel monitor keeping seated character silhouette clear
    const monitorGroup = new THREE.Group();
    monitorGroup.position.set(0.42, 0.76, 0.16);
    monitorGroup.rotation.y = Math.PI - 0.35;

    const stand = new THREE.Mesh(monitorStandGeo, matFrameDark);
    stand.position.y = 0.07;
    const bezel = new THREE.Mesh(monitorBezelGeo, matMonitorBody);
    bezel.position.y = 0.28;
    bezel.castShadow = true;
    const screen = new THREE.Mesh(monitorScreenGeo, matScreenCode);
    screen.position.set(0, 0.28, 0.028);

    monitorGroup.add(stand, bezel, screen);

    const mug = new THREE.Mesh(mugGeo, matNeonAccent);
    mug.position.set(-0.62, 0.82, 0.14);

    // Warm ivory task lamps on end workstations
    if (idx === 0 || idx === 4 || idx === 5 || idx === 9) {
      addDeskLamp(deskGroup, -0.66, 0.76, -0.2);
    }

    deskGroup.add(top, legL, legR, pad, keyboard, monitorGroup, mug);
    root.add(deskGroup);

    buildChair(seatAnchor.position.x, seatAnchor.position.z, seatAnchor.rotationY);
  });

  return { buildChair, addDeskLamp };
}
