import * as THREE from 'three';

export function createEdgePylonBuilder(
  pylonFootGeo: THREE.BoxGeometry,
  matSubStep: THREE.MeshToonMaterial,
  pylonBaseGeo: THREE.BoxGeometry,
  matHardwareTrim: THREE.MeshToonMaterial,
  pylonTowerGeo: THREE.BoxGeometry,
  matDarkHardware: THREE.MeshToonMaterial,
  pylonCapGeo: THREE.BoxGeometry,
  trackMat: <T extends THREE.Material>(m: T) => T,
  pulsingMaterials: { material: THREE.MeshBasicMaterial; baseColor: THREE.Color; speed: number; }[],
  pylonStripGeo: THREE.BoxGeometry,
  pylonSocketGeo: THREE.BoxGeometry,
  root: THREE.Group,
) {
  const buildPylon = (
    x: number,
    z: number,
    coreColor: string,
    pulseSpeed: number,
    pulseActive: boolean,
  ) => {
    const pylonGroup = new THREE.Group();
    pylonGroup.position.set(x, 0, z);

    const foot = new THREE.Mesh(pylonFootGeo, matSubStep);
    foot.position.set(0, -0.5, 0);
    foot.castShadow = true;
    foot.receiveShadow = true;

    const base = new THREE.Mesh(pylonBaseGeo, matHardwareTrim);
    base.position.set(0, -0.34, 0);
    base.castShadow = true;
    base.receiveShadow = true;

    const tower = new THREE.Mesh(pylonTowerGeo, matDarkHardware);
    tower.position.set(0, 0.3, 0);
    tower.castShadow = true;
    tower.receiveShadow = true;

    const cap = new THREE.Mesh(pylonCapGeo, matHardwareTrim);
    cap.position.set(0, 0.91, 0);
    cap.castShadow = true;

    const stripMat = trackMat(new THREE.MeshBasicMaterial({ color: coreColor }));
    if (pulseActive) {
      pulsingMaterials.push({
        material: stripMat,
        baseColor: new THREE.Color(coreColor),
        speed: pulseSpeed,
      });
    }

    const strip = new THREE.Mesh(pylonStripGeo, stripMat);
    strip.position.set(0, 0.3, 0);

    const socket = new THREE.Mesh(pylonSocketGeo, stripMat);
    socket.position.set(0, -0.56, 0);

    pylonGroup.add(foot, base, tower, cap, strip, socket);
    root.add(pylonGroup);
  };

  return { buildPylon };
}
