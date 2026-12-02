import { afterEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { OfficeWorker } from '../model/types';
import { CHARACTER_VISUAL_PRESETS } from '../model/tokens';
import { OfficeAgentManager } from './agentManager';

const worker: OfficeWorker = {
  workerId: 'agent', displayName: 'Agent', role: 'red', modelLabel: 'fixture',
  department: 'red', characterId: CHARACTER_VISUAL_PRESETS[0]!.characterId,
  deskAnchorId: 'red-console-01', seatAnchorId: 'red-console-01',
  status: 'working', initials: 'A', lastUpdatedAt: '', recentEvents: [],
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function agentManager() {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockRejectedValue(new Error('fixture fallback'));
  const scene = new THREE.Scene();
  const gradient = new THREE.DataTexture();
  const manager = new OfficeAgentManager(scene, gradient, 'campus');
  return { scene, gradient, manager };
}

it('reads selection after the scene child-added event when spawning a character', () => {
  const { scene, gradient, manager } = agentManager();
  scene.addEventListener('childadded', () => manager.setSelectedWorker('agent'));
  manager.syncWorkers([worker], false);
  manager.update(0.1, { steppedRetro: true, reducedMotion: false, allowWandering: false });
  let selectionRing: THREE.Mesh | undefined;
  scene.traverse((node) => {
    if (node instanceof THREE.Mesh && node.geometry instanceof THREE.RingGeometry &&
      node.geometry.parameters.outerRadius === 0.48) selectionRing = node;
  });
  expect(selectionRing?.visible).toBe(true);
  expect(manager.getWorkerWorldPosition('agent')).not.toBeNull();
  manager.dispose();
  expect(scene.children).toEqual([]);
  gradient.dispose();
});

it('retains label scratch ownership, status synchronization and removed-agent cleanup', () => {
  const { scene, gradient, manager } = agentManager();
  manager.syncWorkers([worker], false);
  const camera = new THREE.PerspectiveCamera();
  camera.position.set(28, 23, 28);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);
  const labels = manager.projectLabels(camera, 1440, 900);
  expect(labels[0]).toMatchObject({ workerId: 'agent', displayName: 'Agent', status: 'working' });
  manager.syncWorkers([{ ...worker, displayName: 'Updated', status: 'waiting' }], false);
  expect(manager.projectLabels(camera, 1440, 900)).toBe(labels);
  expect(labels[0]).toMatchObject({ displayName: 'Updated', status: 'waiting', badgeIcon: 'wait' });
  manager.syncWorkers([], false);
  expect(scene.children).toEqual([]);
  expect(manager.getWorkerWorldPosition('agent')).toBeNull();
  expect(manager.projectLabels(camera, 1440, 900)).toEqual([]);
  manager.dispose();
  gradient.dispose();
});
