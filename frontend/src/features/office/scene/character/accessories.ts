import * as THREE from 'three';
import { type CharacterAccessory } from '../../model/tokens';

export function buildAccessoryMesh(
  accessory: CharacterAccessory,
  headGroup: THREE.Group,
  pelvisGroup: THREE.Group,
  matAccent: THREE.Material,
  matDark: THREE.Material,
  geometries: THREE.BufferGeometry[],
): void {
  const track = <T extends THREE.BufferGeometry>(g: T) => {
    geometries.push(g);
    return g;
  };

  switch (accessory) {
    case 'visor': {
      const visor = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.09, 0.06)), matAccent);
      visor.position.set(0, 0.02, 0.21);
      headGroup.add(visor);
      break;
    }
    case 'glasses':
    case 'round_glasses': {
      const frame = new THREE.Mesh(track(new THREE.BoxGeometry(0.36, 0.1, 0.04)), matDark);
      frame.position.set(0, 0.02, 0.2);
      headGroup.add(frame);
      break;
    }
    case 'headset':
    case 'headphones': {
      const band = new THREE.Mesh(track(new THREE.BoxGeometry(0.46, 0.06, 0.08)), matDark);
      band.position.set(0, 0.23, 0);
      const earL = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 0.14, 0.14)), matAccent);
      earL.position.set(-0.22, 0.02, 0);
      const earR = new THREE.Mesh(track(new THREE.BoxGeometry(0.06, 0.14, 0.14)), matAccent);
      earR.position.set(0.22, 0.02, 0);
      headGroup.add(band, earL, earR);
      break;
    }
    case 'scarf': {
      const scarf = new THREE.Mesh(track(new THREE.BoxGeometry(0.44, 0.1, 0.32)), matAccent);
      scarf.position.set(0, 0.34, 0);
      pelvisGroup.add(scarf);
      break;
    }
    case 'badge':
    case 'pin': {
      const badge = new THREE.Mesh(track(new THREE.BoxGeometry(0.11, 0.11, 0.04)), matAccent);
      badge.position.set(0.1, 0.22, 0.14);
      pelvisGroup.add(badge);
      break;
    }
    case 'tablet': {
      const pad = new THREE.Mesh(track(new THREE.BoxGeometry(0.18, 0.22, 0.04)), matAccent);
      pad.position.set(-0.24, 0.12, 0.14);
      pad.rotation.y = 0.2;
      pelvisGroup.add(pad);
      break;
    }
    case 'cap_badge': {
      const pin = new THREE.Mesh(track(new THREE.BoxGeometry(0.1, 0.08, 0.05)), matDark);
      pin.position.set(0, 0.21, 0.22);
      headGroup.add(pin);
      break;
    }
  }
}
