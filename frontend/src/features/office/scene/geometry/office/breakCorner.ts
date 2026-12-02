import * as THREE from 'three';

export function addOfficeBreakCorner(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matDeskTop: THREE.MeshToonMaterial,
  matCounterTop: THREE.MeshToonMaterial,
  matMonitorBody: THREE.MeshToonMaterial,
  matNeonAccent: THREE.MeshBasicMaterial,
  matWall: THREE.MeshToonMaterial,
  matGlass: THREE.MeshToonMaterial,
  matFrameDark: THREE.MeshToonMaterial,
  addDeskLamp: (parent: THREE.Object3D, x: number, y: number, z: number) => void,
  root: THREE.Group,
) {
  // 8. Coffee & Break Corner with warm ivory task lamps
  const barBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.3, 0.92, 2.7)), matDeskTop);
  barBase.position.set(11.1, 0.46, 5.85);
  barBase.castShadow = true;
  const barTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(1.38, 0.08, 2.78)), matCounterTop);
  barTop.position.set(11.1, 0.96, 5.85);
  const espressoBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.52, 0.52, 0.68)), matMonitorBody);
  espressoBody.position.set(11.1, 1.26, 5.2);
  const espressoTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.55, 0.12, 0.7)), matNeonAccent);
  espressoTrim.position.set(11.1, 1.44, 5.2);
  const coolerBody = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.46, 1.0, 0.46)), matWall);
  coolerBody.position.set(11.1, 0.5, 7.6);
  const coolerBottle = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.32, 0.44, 0.32)), matGlass);
  coolerBottle.position.set(11.1, 1.22, 7.6);

  const cafeTop = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.64, 0.64, 0.08, 8)), matDeskTop);
  cafeTop.position.set(8.2, 0.72, 6.2);
  cafeTop.castShadow = true;
  const cafeLeg = new THREE.Mesh(trackGeo(new THREE.CylinderGeometry(0.1, 0.14, 0.7, 6)), matFrameDark);
  cafeLeg.position.set(8.2, 0.35, 6.2);

  addDeskLamp(root, 11.1, 1.0, 6.65);
  addDeskLamp(root, 8.2, 0.76, 6.2);

  root.add(barBase, barTop, espressoBody, espressoTrim, coolerBody, coolerBottle, cafeTop, cafeLeg);
}
