import * as THREE from 'three';

export function addCampusLighting(
  root: THREE.Group,
) {
  // Studio Lighting calibrated for the 2x2 quad of 4 team rooms (zero PointLights)
  const hemiLight = new THREE.HemisphereLight(0xebe8e4, 0x43424e, 1.18);
  const keyLight = new THREE.DirectionalLight(0xf4f4f5, 1.18);
  keyLight.position.set(42, 62, 34);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  keyLight.shadow.camera.left = -40;
  keyLight.shadow.camera.right = 40;
  keyLight.shadow.camera.top = 34;
  keyLight.shadow.camera.bottom = -34;
  keyLight.shadow.camera.near = 5;
  keyLight.shadow.camera.far = 160;
  keyLight.shadow.bias = -0.001;
  keyLight.shadow.normalBias = 0.04;
  keyLight.shadow.intensity = 0.28;

  const rimLight = new THREE.DirectionalLight(0xe4e4e7, 0.45);
  rimLight.position.set(-34, 28, -34);

  const frontFillLight = new THREE.DirectionalLight(0xfaf5ef, 0.34);
  frontFillLight.position.set(-24, 34, 38);
  root.add(hemiLight, keyLight, rimLight, frontFillLight);
}
