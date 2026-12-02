import * as THREE from 'three';

export function addPodWorktreeStation(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matChassis: THREE.MeshToonMaterial,
  matHardware: THREE.MeshToonMaterial,
  matTrim: THREE.MeshToonMaterial,
  matEmerald: THREE.MeshBasicMaterial,
  matDarkBezel: THREE.MeshToonMaterial,
  matDiffScreen: THREE.MeshBasicMaterial,
  root: THREE.Group,
  buildPodOperatorPad: (x: number, z: number, rotationY: number, accentMat: THREE.Material, withChair?: boolean) => void,
) {
  // Station 3: pod-worktree (7.2, 0, -4.2) + Git Worktree diff terminal station inside pod-pad-ne (9.7, 0, -6.4)
  const worktreeBay = new THREE.Group();
  worktreeBay.position.set(9.7, 0, -6.4);
  worktreeBay.rotation.y = -Math.PI / 4;

  const wtPlinth = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.58, 0.1, 1.25)),
    matChassis,
  );
  wtPlinth.position.y = 0.05;
  const wtDesk = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(1.52, 0.1, 0.85)),
    matHardware,
  );
  wtDesk.position.set(0, 0.74, 0.05);
  wtDesk.castShadow = true;
  const wtLegL = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.1, 0.7, 0.75)),
    matTrim,
  );
  wtLegL.position.set(-0.68, 0.39, 0.05);
  const wtLegR = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.1, 0.7, 0.75)),
    matTrim,
  );
  wtLegR.position.set(0.68, 0.39, 0.05);

  const wtTower = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.34, 0.85, 0.56)),
    matChassis,
  );
  wtTower.position.set(0.56, 1.21, -0.1);
  const wtBranchStrip = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.05, 0.65, 0.05)),
    matEmerald,
  );
  wtBranchStrip.position.set(0.56, 1.21, 0.2);

  const wtBezel = new THREE.Mesh(
    trackGeo(new THREE.BoxGeometry(0.95, 0.58, 0.06)),
    matDarkBezel,
  );
  wtBezel.position.set(-0.14, 1.12, 0.05);
  const wtScreen = new THREE.Mesh(
    trackGeo(new THREE.PlaneGeometry(0.86, 0.48)),
    matDiffScreen,
  );
  wtScreen.position.set(-0.14, 1.12, 0.085);

  worktreeBay.add(wtPlinth, wtDesk, wtLegL, wtLegR, wtTower, wtBranchStrip, wtBezel, wtScreen);
  root.add(worktreeBay);
  buildPodOperatorPad(7.2, -4.2, -Math.PI / 4, matEmerald, true);
}
