import * as THREE from 'three';
import { type CharacterHairStyle } from '../../model/tokens';

export function buildHairGroup(
  hairStyle: CharacterHairStyle,
  matHair: THREE.Material,
  matAccent: THREE.Material,
  geometries: THREE.BufferGeometry[],
): THREE.Group {
  const hair = new THREE.Group();
  const track = <T extends THREE.BufferGeometry>(g: T) => {
    geometries.push(g);
    return g;
  };

  // Base skull cap on back and top
  const cap = new THREE.Mesh(track(new THREE.BoxGeometry(0.42, 0.14, 0.42)), matHair);
  cap.position.set(0, 0.17, -0.01);
  const back = new THREE.Mesh(track(new THREE.BoxGeometry(0.41, 0.3, 0.12)), matHair);
  back.position.set(0, 0.04, -0.17);
  hair.add(cap, back);

  switch (hairStyle) {
    case 'spiky': {
      for (const sx of [-0.11, 0, 0.11]) {
        const spike = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.14, 0.14)), matHair);
        spike.position.set(sx, 0.25, 0.03);
        hair.add(spike);
      }
      break;
    }
    case 'bob': {
      const leftDrop = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.34, 0.24)), matHair);
      leftDrop.position.set(-0.21, -0.02, -0.04);
      const rightDrop = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.34, 0.24)), matHair);
      rightDrop.position.set(0.21, -0.02, -0.04);
      hair.add(leftDrop, rightDrop);
      break;
    }
    case 'beanie': {
      const beanie = new THREE.Mesh(track(new THREE.BoxGeometry(0.44, 0.18, 0.44)), matAccent);
      beanie.position.set(0, 0.2, 0);
      const pom = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.1, 0.14)), matHair);
      pom.position.set(0, 0.32, 0);
      hair.add(beanie, pom);
      break;
    }
    case 'ponytail': {
      const tail = new THREE.Mesh(track(new THREE.BoxGeometry(0.14, 0.28, 0.12)), matHair);
      tail.position.set(0, 0.06, -0.26);
      tail.rotation.x = 0.25;
      const band = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.05, 0.14)), matAccent);
      band.position.set(0, 0.15, -0.23);
      hair.add(tail, band);
      break;
    }
    case 'bun': {
      const bun = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.16, 0.18)), matHair);
      bun.position.set(0, 0.29, -0.08);
      hair.add(bun);
      break;
    }
    case 'cap': {
      const crown = new THREE.Mesh(track(new THREE.BoxGeometry(0.43, 0.14, 0.43)), matAccent);
      crown.position.set(0, 0.2, 0);
      const brim = new THREE.Mesh(track(new THREE.BoxGeometry(0.4, 0.04, 0.18)), matAccent);
      brim.position.set(0, 0.14, 0.24);
      hair.add(crown, brim);
      break;
    }
    case 'layered': {
      const sideL = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.26, 0.2)), matHair);
      sideL.position.set(-0.2, 0.02, -0.02);
      const sideR = new THREE.Mesh(track(new THREE.BoxGeometry(0.08, 0.26, 0.2)), matHair);
      sideR.position.set(0.2, 0.02, -0.02);
      hair.add(sideL, sideR);
      break;
    }
    case 'swept':
    case 'sidepart':
    case 'crop':
    default: {
      const wave = new THREE.Mesh(track(new THREE.BoxGeometry(0.38, 0.08, 0.22)), matHair);
      wave.position.set(0.02, 0.24, 0.06);
      hair.add(wave);
      break;
    }
  }
  return hair;
}
