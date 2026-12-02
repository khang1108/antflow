import * as THREE from 'three';
import type { OfficeSharedPalette } from '../paletteAndTextures';
import type { ResourceTracker } from '../resourceTracker';
import { addDeskLamp } from './deskDecor';

export function addWorkstationDesk(
  parent: THREE.Object3D,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  x: number,
  z: number,
  options: {
    rotationY?: number;
    dualMonitor?: boolean;
    screenMatLeft?: THREE.Material;
    screenMatRight?: THREE.Material;
    accentMat?: THREE.Material;
    withLamp?: boolean;
    withTower?: boolean;
  } = {},
): THREE.Group {
  const group = new THREE.Group();
  group.position.set(x, 0, z);
  group.rotation.y = options.rotationY ?? 0;

  const top = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(2.8, 0.12, 1.38)),
    palette.matDeskTop,
  );
  top.position.y = 0.84;
  top.castShadow = true;
  top.receiveShadow = true;

  const legGeo = tracker.trackGeo(new THREE.BoxGeometry(0.15, 0.82, 1.22));
  const legL = new THREE.Mesh(legGeo, palette.matFrameDark);
  legL.position.set(-1.24, 0.41, 0);
  legL.castShadow = true;
  const legR = new THREE.Mesh(legGeo, palette.matFrameDark);
  legR.position.set(1.24, 0.41, 0);
  legR.castShadow = true;

  const modesty = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(2.46, 0.44, 0.07)),
    palette.matFrameDark,
  );
  modesty.position.set(0, 0.58, -0.54);

  const pad = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.88, 0.02, 0.68)),
    palette.matDeskPad,
  );
  pad.position.set(-0.04, 0.908, 0.22);

  const keyboard = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.82, 0.036, 0.28)),
    palette.matMonitorBody,
  );
  keyboard.position.set(-0.1, 0.928, 0.24);

  const mouse = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.17, 0.032, 0.24)),
    palette.matMonitorBody,
  );
  mouse.position.set(0.48, 0.928, 0.24);

  const addMonitor = (
    mx: number,
    mz: number,
    yaw: number,
    mat: THREE.Material,
    wide = false,
  ) => {
    const mon = new THREE.Group();
    mon.position.set(mx, 0.9, mz);
    mon.rotation.y = yaw;
    const stand = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.19, 0.22, 0.16)),
      palette.matFrameDark,
    );
    stand.position.y = 0.11;
    const bw = wide ? 1.66 : 1.2;
    const bh = wide ? 0.78 : 0.74;
    const sw = wide ? 1.52 : 1.08;
    const sh = wide ? 0.66 : 0.62;
    const bezel = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(bw, bh, 0.08)),
      palette.matMonitorBody,
    );
    bezel.position.y = 0.48;
    bezel.castShadow = true;
    const screen = new THREE.Mesh(
      tracker.trackGeo(new THREE.PlaneGeometry(sw, sh)),
      mat,
    );
    screen.position.set(0, 0.48, 0.044);
    mon.add(stand, bezel, screen);
    group.add(mon);
  };

  if (options.dualMonitor) {
    addMonitor(-0.6, -0.28, 0.18, options.screenMatLeft ?? palette.matScreenCode, false);
    addMonitor(0.6, -0.28, -0.18, options.screenMatRight ?? palette.matScreenDiff, false);
  } else {
    addMonitor(0, -0.28, 0, options.screenMatLeft ?? palette.matScreenCode, true);
  }

  const mug = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.17, 0.2, 0.17)),
    options.accentMat ?? palette.matPlatinum,
  );
  mug.position.set(-1.04, 1.0, 0.26);

  if (options.withLamp) {
    addDeskLamp(group, palette, tracker, -1.08, 0.9, -0.26);
  }

  if (options.withTower) {
    const tower = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.42, 0.72, 0.66)),
      palette.matMonitorBody,
    );
    tower.position.set(1.1, 1.26, -0.16);
    const towerStrip = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.06, 0.54, 0.05)),
      options.accentMat ?? palette.matEmerald,
    );
    towerStrip.position.set(1.1, 1.26, 0.18);
    group.add(tower, towerStrip);
  }

  group.add(top, legL, legR, modesty, pad, keyboard, mouse, mug);
  parent.add(group);
  return group;
}
