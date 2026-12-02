import * as THREE from 'three';

export function addOfficeLighting(
  includeLights: boolean,
  root: THREE.Group,
) {
  // Balanced studio lighting + restrained warm interior fill so Chibis never over-expose
  if (includeLights !== false) {
    const hemiLight = new THREE.HemisphereLight(0xe4e4e7, 0x3f3f4a, 1.12);
    const keyLight = new THREE.DirectionalLight(0xf4f4f5, 1.18);
    keyLight.position.set(18, 28, 14);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -18;
    keyLight.shadow.camera.right = 18;
    keyLight.shadow.camera.top = 14;
    keyLight.shadow.camera.bottom = -14;
    keyLight.shadow.camera.near = 5;
    keyLight.shadow.camera.far = 65;
    keyLight.shadow.bias = -0.001;
    keyLight.shadow.normalBias = 0.04;
    keyLight.shadow.intensity = 0.28;

    const frontFillLight = new THREE.DirectionalLight(0xf4f4f5, 0.28);
    frontFillLight.position.set(-14, 22, 22);

    const rimLight = new THREE.DirectionalLight(0xe4e4e7, 0.45);
    rimLight.position.set(-18, 18, -18);

    const warmWorkLight = new THREE.PointLight(0xfff7ed, 18, 30, 1.4);
    warmWorkLight.position.set(-3, 5.5, 1.5);

    const silverMeetingLight = new THREE.PointLight(0xf4f4f5, 16, 26, 1.4);
    silverMeetingLight.position.set(7.5, 5.0, -3.5);

    root.add(
      hemiLight,
      keyLight,
      frontFillLight,
      rimLight,
      warmWorkLight,
      silverMeetingLight,
    );
  }
}
