import * as THREE from 'three';
import { FLOOR_DEPTH, FLOOR_WIDTH } from '../../../simulation/floorPlan';

export function addOfficeWalls(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matWall: THREE.MeshToonMaterial,
  root: THREE.Group,
  matWallTrim: THREE.MeshToonMaterial,
  matWallCove: THREE.MeshBasicMaterial,
  matMonitorBody: THREE.MeshToonMaterial,
  trackMat: <T extends THREE.Material>(m: T) => T,
  winTextures: THREE.CanvasTexture<HTMLCanvasElement>[],
  matScreenChart: THREE.MeshBasicMaterial,
) {
  // 3. Cut-away North & West walls + #8e90a2 brushed trim + soft-ivory cove lip + night skyline windows
  const northWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH, 2.75, 0.35)),
    matWall,
  );
  northWall.position.set(0, 1.375, -8.82);
  northWall.receiveShadow = true;
  root.add(northWall);

  const northBeltTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH + 0.05, 0.1, 0.42)),
    matWallTrim,
  );
  northBeltTrim.position.set(0, 0.92, -8.8);
  const northCapTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH + 0.06, 0.06, 0.44)),
    matWallTrim,
  );
  northCapTrim.position.set(0, 2.77, -8.82);
  const northCoveStrip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(FLOOR_WIDTH + 0.04, 0.032, 0.06)),
    matWallCove,
  );
  northCoveStrip.position.set(0, 2.724, -8.63);
  root.add(northBeltTrim, northCapTrim, northCoveStrip);

  const westWall = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.35, 2.75, FLOOR_DEPTH)),
    matWall,
  );
  westWall.position.set(-12.82, 1.375, 0);
  westWall.receiveShadow = true;
  root.add(westWall);

  const westBeltTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.42, 0.1, FLOOR_DEPTH + 0.05)),
    matWallTrim,
  );
  westBeltTrim.position.set(-12.8, 0.92, 0);
  const westCapTrim = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.44, 0.06, FLOOR_DEPTH + 0.06)),
    matWallTrim,
  );
  westCapTrim.position.set(-12.82, 2.77, 0);
  const westCoveStrip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.06, 0.032, FLOOR_DEPTH + 0.04)),
    matWallCove,
  );
  westCoveStrip.position.set(-12.63, 2.724, 0);
  root.add(westBeltTrim, westCapTrim, westCoveStrip);

  // Night city skyline panoramic windows
  const winFrameGeo = trackGeo(new THREE.BoxGeometry(3.0, 1.3, 0.14));
  const winPaneGeo = trackGeo(new THREE.PlaneGeometry(2.8, 1.12));
  const winXCoords = [-9.4, -5.2, -1.0] as const;
  winXCoords.forEach((wx, idx) => {
    const frame = new THREE.Mesh(winFrameGeo, matMonitorBody);
    frame.position.set(wx, 1.85, -8.63);
    const winMat = trackMat(new THREE.MeshBasicMaterial({ map: winTextures[idx] }));
    const pane = new THREE.Mesh(winPaneGeo, winMat);
    pane.position.set(wx, 1.85, -8.55);
    root.add(frame, pane);
  });

  // Wall-mounted crisp telemetry KPI display in Meeting Room
  const wallTvFrame = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(3.2, 1.5, 0.14)),
    matMonitorBody,
  );
  wallTvFrame.position.set(7.5, 1.82, -8.6);
  const wallTvScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(2.9, 1.25)),
    matScreenChart,
  );
  wallTvScreen.position.set(7.5, 1.82, -8.52);
  root.add(wallTvFrame, wallTvScreen);
}
