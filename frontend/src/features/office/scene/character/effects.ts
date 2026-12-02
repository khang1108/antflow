import * as THREE from 'three';
import { OFFICE_TOKENS } from '../../model/tokens';

export function createCharacterEffects(
  trackMat: <T extends THREE.Material>(m: T) => T,
  trackGeo: <T extends THREE.BufferGeometry>(g: T) => T,
  root: THREE.Group,
) {
  // Contact shadow disc
  const shadowMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#09090b',
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    }),
  );
  const shadowDisc = new THREE.Mesh(
    trackGeo(new THREE.CircleGeometry(0.32, 8)),
    shadowMat,
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.025;
  root.add(shadowDisc);

  // Octagonal selection & status ring
  const ringMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: OFFICE_TOKENS.accent,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
    }),
  );
  const ringMesh = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.38, 0.48, 8)),
    ringMat,
  );
  ringMesh.rotation.x = -Math.PI / 2;
  ringMesh.position.y = 0.032;
  ringMesh.visible = false;
  root.add(ringMesh);

  // Holo-Relay luminous emitter base ring
  const holoBaseMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.68,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  const holoBaseRing = new THREE.Mesh(
    trackGeo(new THREE.RingGeometry(0.34, 0.41, 16)),
    holoBaseMat,
  );
  holoBaseRing.rotation.x = -Math.PI / 2;
  holoBaseRing.position.y = 0.04;
  holoBaseRing.visible = false;
  root.add(holoBaseRing);

  // Body scale wrapper for landing squash-and-stretch & holo hover without distorting shadow or ring
  const bodyScaleGroup = new THREE.Group();
  root.add(bodyScaleGroup);

  // Subtle floating wire halo around Holo-Relay projections
  const holoOrbitMat = trackMat(
    new THREE.MeshBasicMaterial({
      color: '#38bdf8',
      transparent: true,
      opacity: 0.54,
      depthWrite: false,
    }),
  );
  const holoOrbitHalo = new THREE.Mesh(
    trackGeo(new THREE.TorusGeometry(0.41, 0.012, 6, 20)),
    holoOrbitMat,
  );
  holoOrbitHalo.rotation.x = Math.PI / 2;
  holoOrbitHalo.position.y = 0.66;
  holoOrbitHalo.visible = false;
  bodyScaleGroup.add(holoOrbitHalo);

  return {
    bodyScaleGroup,
    holoBaseMat,
    holoOrbitMat,
    holoBaseRing,
    holoOrbitHalo,
    shadowMat,
    shadowDisc,
    ringMesh,
    ringMat,
  };
}

export type CharacterEffects = ReturnType<typeof createCharacterEffects>;
