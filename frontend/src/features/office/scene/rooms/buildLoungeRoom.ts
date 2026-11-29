import * as THREE from 'three';
import type { CampusRoomSpec } from '../../simulation/campusLayout';
import { addDeskLamp, addOfficeChair, addPlanter } from '../shared/furniturePrimitives';
import type { OfficeSharedPalette } from '../shared/paletteAndTextures';
import type { ResourceTracker } from '../shared/resourceTracker';
import { buildStageRoomShell, type StageRoomShellHandle } from '../shared/roomShell';

export function buildLoungeRoom(
  room: CampusRoomSpec,
  palette: OfficeSharedPalette,
  tracker: ResourceTracker,
  gradientMap: THREE.DataTexture,
): StageRoomShellHandle {
  const shell = buildStageRoomShell(room, palette, tracker, {
    useLoungeFloor: true,
    wallStyle: 'windows',
    gradientMap,
  });
  const root = shell.group;

  // NW Quadrant: Warm woven rug + L-Shaped Plush Sofa + Coffee Table + 2 Armchairs
  const rug = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(8.0, 0.02, 6.0)),
    palette.matChairWarm,
  );
  rug.position.set(-5.4, 0.015, -3.9);
  rug.receiveShadow = true;
  root.add(rug);

  // L-Sofa base & backrests
  const sofaBackSeat = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(5.4, 0.46, 1.38)),
    palette.matSofa,
  );
  sofaBackSeat.position.set(-6.1, 0.23, -5.35);
  sofaBackSeat.castShadow = true;
  const sofaBackRest = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(5.4, 0.64, 0.32)),
    palette.matSofaCushion,
  );
  sofaBackRest.position.set(-6.1, 0.74, -5.95);
  sofaBackRest.castShadow = true;

  const sofaSideSeat = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.38, 0.46, 3.4)),
    palette.matSofa,
  );
  sofaSideSeat.position.set(-8.1, 0.23, -3.7);
  sofaSideSeat.castShadow = true;
  const sofaSideRest = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.32, 0.64, 3.4)),
    palette.matSofaCushion,
  );
  sofaSideRest.position.set(-8.68, 0.74, -3.7);
  sofaSideRest.castShadow = true;
  root.add(sofaBackSeat, sofaBackRest, sofaSideSeat, sofaSideRest);

  // Coffee table + mugs
  const coffeeTableTop = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(2.95, 0.12, 1.72)),
    palette.matDeskTop,
  );
  coffeeTableTop.position.set(-5.1, 0.52, -3.4);
  coffeeTableTop.castShadow = true;
  const coffeeTableBase = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.9, 0.46, 1.1)),
    palette.matFrameDark,
  );
  coffeeTableBase.position.set(-5.1, 0.23, -3.4);
  const mug1 = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.12, 0.12, 0.2, 8)),
    palette.matAmber,
  );
  mug1.position.set(-5.8, 0.66, -3.3);
  const mug2 = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.12, 0.12, 0.2, 8)),
    palette.matSky,
  );
  mug2.position.set(-4.4, 0.66, -3.5);
  root.add(coffeeTableTop, coffeeTableBase, mug1, mug2);

  // Two Lounge Armchairs
  const addArmchair = (x: number, z: number, rotY: number) => {
    const chair = new THREE.Group();
    chair.position.set(x, 0, z);
    chair.rotation.y = rotY;
    const seat = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(1.38, 0.46, 1.3)),
      palette.matSofa,
    );
    seat.position.y = 0.23;
    seat.castShadow = true;
    const back = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(1.38, 0.58, 0.3)),
      palette.matSofaCushion,
    );
    back.position.set(0, 0.72, -0.5);
    const armGeo = tracker.trackGeo(new THREE.BoxGeometry(0.24, 0.36, 1.3));
    const armL = new THREE.Mesh(armGeo, palette.matSofaCushion);
    armL.position.set(-0.58, 0.58, 0);
    const armR = new THREE.Mesh(armGeo, palette.matSofaCushion);
    armR.position.set(0.58, 0.58, 0);
    chair.add(seat, back, armL, armR);
    root.add(chair);
  };
  addArmchair(-2.9, -3.7, -Math.PI / 2);
  addArmchair(-5.1, -1.55, Math.PI);

  // NE Quadrant: Espresso Coffee Counter + Vending Machine + 2 Beanbags
  const barBody = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(2.05, 1.12, 4.1)),
    palette.matDeskTop,
  );
  barBody.position.set(7.55, 0.56, -4.7);
  barBody.castShadow = true;
  const barTop = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(2.22, 0.12, 4.28)),
    palette.matChairWarm,
  );
  barTop.position.set(7.55, 1.18, -4.7);
  const espresso = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.94, 0.76, 1.08)),
    palette.matMonitorBody,
  );
  espresso.position.set(7.55, 1.6, -5.45);
  const espressoLed = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.98, 0.14, 1.1)),
    palette.matAmber,
  );
  espressoLed.position.set(7.55, 1.88, -5.45);
  addDeskLamp(root, palette, tracker, 7.55, 1.24, -3.3);
  root.add(barBody, barTop, espresso, espressoLed);

  // Vending Machine
  const vendBody = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.68, 2.45, 1.26)),
    palette.matFrameDark,
  );
  vendBody.position.set(7.85, 1.225, -1.95);
  vendBody.castShadow = true;
  const vendWindow = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.18, 1.46, 0.96)),
    palette.matSky,
  );
  vendWindow.position.set(7.0, 1.42, -1.95);
  root.add(vendBody, vendWindow);

  // 2 Beanbags
  for (const [bx, bz, mat] of [
    [3.2, -4.7, palette.matAmber],
    [4.8, -5.6, palette.matTeal],
  ] as const) {
    const bag = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(0.86, 0.96, 0.5, 8)),
      palette.matSofaCushion,
    );
    bag.position.set(bx, 0.25, bz);
    bag.castShadow = true;
    const pip = new THREE.Mesh(
      tracker.trackGeo(new THREE.TorusGeometry(0.78, 0.05, 6, 8)),
      mat,
    );
    pip.rotation.x = Math.PI / 2;
    pip.position.set(bx, 0.49, bz);
    root.add(bag, pip);
  }

  // SW Quadrant: 2 Retro 16-bit Arcade Cabinets + Bookshelf + Reading Chair
  for (const [ax, accent] of [
    [-7.8, palette.matRose],
    [-5.5, palette.matSky],
  ] as const) {
    const cab = new THREE.Group();
    cab.position.set(ax, 0, 5.1);
    const base = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(1.44, 1.12, 1.32)),
      palette.matFrameDark,
    );
    base.position.y = 0.56;
    base.castShadow = true;
    const top = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(1.44, 1.26, 1.02)),
      palette.matMonitorBody,
    );
    top.position.set(0, 1.72, 0.14);
    const screen = new THREE.Mesh(
      tracker.trackGeo(new THREE.PlaneGeometry(1.12, 0.82)),
      palette.matScreenArcade,
    );
    screen.position.set(0, 1.62, -0.39);
    screen.rotation.y = Math.PI;
    const marquee = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(1.22, 0.26, 0.14)),
      accent,
    );
    marquee.position.set(0, 2.22, -0.38);
    const stick = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 0.22, 6)),
      accent,
    );
    stick.position.set(-0.28, 1.22, -0.38);
    cab.add(base, top, screen, marquee, stick);
    root.add(cab);
  }

  const shelf = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(2.45, 2.18, 0.9)),
    palette.matDeskTop,
  );
  shelf.position.set(-3.1, 1.09, 5.7);
  shelf.castShadow = true;
  root.add(shelf);
  addOfficeChair(root, palette, tracker, -3.1, 3.85, 0, true);

  // SE Quadrant: Games Rug + Mini Ping-Pong Table
  const gamesRug = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(5.8, 0.02, 4.1)),
    palette.matDeskPad,
  );
  gamesRug.position.set(5.8, 0.015, 4.5);
  gamesRug.receiveShadow = true;
  root.add(gamesRug);

  const ppLegGeo = tracker.trackGeo(new THREE.BoxGeometry(0.2, 0.82, 0.2));
  for (const [lx, lz] of [
    [4.0, 3.45],
    [7.6, 3.45],
    [4.0, 5.55],
    [7.6, 5.55],
  ] as const) {
    const leg = new THREE.Mesh(ppLegGeo, palette.matFrameDark);
    leg.position.set(lx, 0.41, lz);
    root.add(leg);
  }
  const ppTop = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(4.4, 0.12, 2.52)),
    palette.matPingPongTop,
  );
  ppTop.position.set(5.8, 0.84, 4.5);
  ppTop.castShadow = true;
  const ppLine = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(4.24, 0.015, 0.09)),
    palette.matPlatinum,
  );
  ppLine.position.set(5.8, 0.905, 4.5);
  const ppNet = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.06, 0.26, 2.58)),
    palette.matPlatinum,
  );
  ppNet.position.set(5.8, 1.02, 4.5);
  root.add(ppTop, ppLine, ppNet);

  // Corner Planters
  addPlanter(root, palette, tracker, -9.1, -6.6, 0.9);
  addPlanter(root, palette, tracker, 9.1, -6.6, 0.9);
  addPlanter(root, palette, tracker, -9.1, 6.6, 0.9);
  addPlanter(root, palette, tracker, 9.1, 6.6, 0.9);

  return shell;
}
