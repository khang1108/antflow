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

  // NW Quadrant: Warm woven rug + L-Shaped Plush Sofa + Coffee Table + 2 Armchairs (seat height = 0.34u)
  const rug = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(5.8, 0.02, 4.4)),
    palette.matChairWarm,
  );
  rug.position.set(-5.8, 0.015, -4.1);
  rug.receiveShadow = true;
  root.add(rug);

  // L-Sofa base & backrests
  const sofaBackSeat = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(4.2, 0.34, 0.9)),
    palette.matSofa,
  );
  sofaBackSeat.position.set(-6.5, 0.17, -5.4);
  sofaBackSeat.castShadow = true;
  const sofaBackRest = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(4.2, 0.42, 0.24)),
    palette.matSofaCushion,
  );
  sofaBackRest.position.set(-6.5, 0.55, -5.85);
  sofaBackRest.castShadow = true;

  const sofaSideSeat = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.9, 0.34, 2.4)),
    palette.matSofa,
  );
  sofaSideSeat.position.set(-8.15, 0.17, -4.0);
  sofaSideSeat.castShadow = true;
  const sofaSideRest = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.24, 0.42, 2.4)),
    palette.matSofaCushion,
  );
  sofaSideRest.position.set(-8.55, 0.55, -4.0);
  sofaSideRest.castShadow = true;
  root.add(sofaBackSeat, sofaBackRest, sofaSideSeat, sofaSideRest);

  // Coffee table + mugs
  const coffeeTableTop = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.8, 0.08, 1.1)),
    palette.matDeskTop,
  );
  coffeeTableTop.position.set(-5.4, 0.42, -3.5);
  coffeeTableTop.castShadow = true;
  const coffeeTableBase = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.1, 0.36, 0.6)),
    palette.matFrameDark,
  );
  coffeeTableBase.position.set(-5.4, 0.18, -3.5);
  const mug1 = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 8)),
    palette.matAmber,
  );
  mug1.position.set(-5.8, 0.52, -3.4);
  const mug2 = new THREE.Mesh(
    tracker.trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.12, 8)),
    palette.matSky,
  );
  mug2.position.set(-5.0, 0.52, -3.6);
  root.add(coffeeTableTop, coffeeTableBase, mug1, mug2);

  // Two Lounge Armchairs
  const addArmchair = (x: number, z: number, rotY: number) => {
    const chair = new THREE.Group();
    chair.position.set(x, 0, z);
    chair.rotation.y = rotY;
    const seat = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.86, 0.34, 0.82)),
      palette.matSofa,
    );
    seat.position.y = 0.17;
    seat.castShadow = true;
    const back = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.86, 0.4, 0.22)),
      palette.matSofaCushion,
    );
    back.position.set(0, 0.52, -0.32);
    const armGeo = tracker.trackGeo(new THREE.BoxGeometry(0.16, 0.24, 0.82));
    const armL = new THREE.Mesh(armGeo, palette.matSofaCushion);
    armL.position.set(-0.38, 0.42, 0);
    const armR = new THREE.Mesh(armGeo, palette.matSofaCushion);
    armR.position.set(0.38, 0.42, 0);
    chair.add(seat, back, armL, armR);
    root.add(chair);
  };
  addArmchair(-3.3, -3.8, -Math.PI / 2);
  addArmchair(-5.4, -2.0, Math.PI);

  // NE Quadrant: Espresso Coffee Counter + Vending Machine + 2 Beanbags
  const barBody = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.4, 0.9, 3.0)),
    palette.matDeskTop,
  );
  barBody.position.set(7.8, 0.45, -4.8);
  barBody.castShadow = true;
  const barTop = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.5, 0.08, 3.1)),
    palette.matChairWarm,
  );
  barTop.position.set(7.8, 0.94, -4.8);
  const espresso = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.55, 0.52, 0.7)),
    palette.matMonitorBody,
  );
  espresso.position.set(7.8, 1.24, -5.4);
  const espressoLed = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.58, 0.1, 0.72)),
    palette.matAmber,
  );
  espressoLed.position.set(7.8, 1.42, -5.4);
  addDeskLamp(root, palette, tracker, 7.8, 0.98, -3.8);
  root.add(barBody, barTop, espresso, espressoLed);

  // Vending Machine
  const vendBody = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.1, 1.9, 0.84)),
    palette.matFrameDark,
  );
  vendBody.position.set(8.1, 0.95, -2.35);
  vendBody.castShadow = true;
  const vendWindow = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.14, 1.05, 0.64)),
    palette.matSky,
  );
  vendWindow.position.set(7.52, 1.12, -2.35);
  root.add(vendBody, vendWindow);

  // 2 Beanbags (seat height 0.34u)
  for (const [bx, bz, mat] of [
    [3.4, -4.8, palette.matAmber],
    [4.7, -5.7, palette.matTeal],
  ] as const) {
    const bag = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(0.5, 0.58, 0.34, 8)),
      palette.matSofaCushion,
    );
    bag.position.set(bx, 0.17, bz);
    bag.castShadow = true;
    const pip = new THREE.Mesh(
      tracker.trackGeo(new THREE.TorusGeometry(0.46, 0.03, 6, 8)),
      mat,
    );
    pip.rotation.x = Math.PI / 2;
    pip.position.set(bx, 0.33, bz);
    root.add(bag, pip);
  }

  // SW Quadrant: 2 Retro 16-bit Arcade Cabinets + Bookshelf + Reading Chair
  for (const [ax, accent] of [
    [-7.9, palette.matRose],
    [-5.9, palette.matSky],
  ] as const) {
    const cab = new THREE.Group();
    cab.position.set(ax, 0, 5.1);
    const base = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.92, 0.85, 0.9)),
      palette.matFrameDark,
    );
    base.position.y = 0.425;
    base.castShadow = true;
    const top = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.92, 0.95, 0.68)),
      palette.matMonitorBody,
    );
    top.position.set(0, 1.32, 0.1);
    const screen = new THREE.Mesh(
      tracker.trackGeo(new THREE.PlaneGeometry(0.7, 0.52)),
      palette.matScreenArcade,
    );
    screen.position.set(0, 1.24, -0.25);
    screen.rotation.y = Math.PI;
    const marquee = new THREE.Mesh(
      tracker.trackGeo(new THREE.BoxGeometry(0.78, 0.18, 0.1)),
      accent,
    );
    marquee.position.set(0, 1.68, -0.24);
    const stick = new THREE.Mesh(
      tracker.trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.14, 6)),
      accent,
    );
    stick.position.set(-0.18, 0.92, -0.25);
    cab.add(base, top, screen, marquee, stick);
    root.add(cab);
  }

  const shelf = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(1.4, 1.6, 0.6)),
    palette.matDeskTop,
  );
  shelf.position.set(-3.6, 0.8, 5.75);
  shelf.castShadow = true;
  root.add(shelf);
  addOfficeChair(root, palette, tracker, -3.6, 4.1, 0, true);

  // SE Quadrant: Mini Ping-Pong Table
  const ppLegGeo = tracker.trackGeo(new THREE.BoxGeometry(0.12, 0.72, 0.12));
  for (const [lx, lz] of [
    [4.6, 3.8],
    [7.2, 3.8],
    [4.6, 5.2],
    [7.2, 5.2],
  ] as const) {
    const leg = new THREE.Mesh(ppLegGeo, palette.matFrameDark);
    leg.position.set(lx, 0.36, lz);
    root.add(leg);
  }
  const ppTop = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(3.1, 0.08, 1.8)),
    palette.matPingPongTop,
  );
  ppTop.position.set(5.9, 0.74, 4.5);
  ppTop.castShadow = true;
  const ppLine = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(3.0, 0.01, 0.05)),
    palette.matPlatinum,
  );
  ppLine.position.set(5.9, 0.785, 4.5);
  const ppNet = new THREE.Mesh(
    tracker.trackGeo(new THREE.BoxGeometry(0.04, 0.18, 1.84)),
    palette.matPlatinum,
  );
  ppNet.position.set(5.9, 0.87, 4.5);
  root.add(ppTop, ppLine, ppNet);

  // Corner Planters
  addPlanter(root, palette, tracker, -9.1, -6.6, 0.9);
  addPlanter(root, palette, tracker, 9.1, -6.6, 0.9);
  addPlanter(root, palette, tracker, -9.1, 6.6, 0.9);
  addPlanter(root, palette, tracker, 9.1, 6.6, 0.9);

  return shell;
}
