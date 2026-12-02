import * as THREE from 'three';

export function addOfficeReviewHub(
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  matDeskTop: THREE.MeshToonMaterial,
  matNeonAccent: THREE.MeshBasicMaterial,
  matFrameDark: THREE.MeshToonMaterial,
  root: THREE.Group,
  matBorderTrim: THREE.MeshToonMaterial,
  matWhiteboard: THREE.MeshBasicMaterial,
  matSuccessBar: THREE.MeshBasicMaterial,
  matMonitorBody: THREE.MeshToonMaterial,
  matScreenReview: THREE.MeshBasicMaterial,
) {
  // 6. Collaboration Hub (standing huddle island + obsidian glassboard)
  const huddleTop = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.1, 0.1, 1.3)), matDeskTop);
  huddleTop.position.set(0.8, 0.94, 5.8);
  huddleTop.castShadow = true;
  const huddleTrim = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.14, 0.05, 1.34)), matNeonAccent);
  huddleTrim.position.set(0.8, 0.88, 5.8);
  const huddlePedestal = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.9, 0.86, 0.55)), matFrameDark);
  huddlePedestal.position.set(0.8, 0.43, 5.8);
  root.add(huddleTop, huddleTrim, huddlePedestal);

  const wbStand = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.28, 0.72, 1.4)), matFrameDark);
  wbStand.position.set(2.5, 0.36, 5.8);
  const wbBoard = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.14, 1.35, 1.7)), matBorderTrim);
  wbBoard.position.set(2.5, 1.35, 5.8);
  wbBoard.castShadow = true;
  const wbArt = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(1.52, 1.15)), matWhiteboard);
  wbArt.position.set(2.41, 1.35, 5.8);
  wbArt.rotation.y = -Math.PI / 2;
  root.add(wbStand, wbBoard, wbArt);

  // 7. Review / Approval Corner podium + twin approval displays
  const revBase = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.2, 0.88, 0.88)), matDeskTop);
  revBase.position.set(-8.4, 0.44, 6.25);
  revBase.castShadow = true;
  const revAccent = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(2.24, 0.09, 0.92)), matSuccessBar);
  revAccent.position.set(-8.4, 0.9, 6.25);
  root.add(revBase, revAccent);

  for (const sx of [-8.95, -7.85]) {
    const revBezel = new THREE.Mesh(trackGeo(new THREE.BoxGeometry(0.75, 0.48, 0.06)), matMonitorBody);
    revBezel.position.set(sx, 1.24, 6.32);
    const revScreen = new THREE.Mesh(trackGeo(new THREE.PlaneGeometry(0.67, 0.4)), matScreenReview);
    revScreen.position.set(sx, 1.24, 6.285);
    revScreen.rotation.y = Math.PI;
    root.add(revBezel, revScreen);
  }
}
