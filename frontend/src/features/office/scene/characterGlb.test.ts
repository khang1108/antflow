import { afterEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { CHARACTER_VISUAL_PRESETS } from '../model/tokens';
import { createCharacterAdapter } from './characterAdapter';

const preset = { ...CHARACTER_VISUAL_PRESETS[0]!, glbUrl: '/fixture.glb' };

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('keeps the adapter-local GLB cache and ignores a load arriving after disposal', async () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  let complete!: (value: GLTF) => void;
  const promise = new Promise<GLTF>((resolve) => { complete = resolve; });
  const load = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockReturnValue(promise);
  const gradient = new THREE.DataTexture();
  const adapter = createCharacterAdapter(gradient);
  const disposed = adapter.spawn('disposed', preset);
  const active = adapter.spawn('active', preset);
  disposed.dispose();
  const scene = new THREE.Group();
  scene.name = 'LoadedCharacterFixture';
  const geometry = new THREE.BoxGeometry(1, 2, 1);
  const material = new THREE.MeshToonMaterial();
  scene.add(new THREE.Mesh(geometry, material));
  complete({ scene, animations: [] } as unknown as GLTF);
  await promise;
  expect(load).toHaveBeenCalledTimes(1);
  expect(load).toHaveBeenCalledWith('/fixture.glb');
  expect(disposed.root.children).toEqual([]);
  const loaded = active.root.getObjectByName('LoadedCharacterFixture');
  expect(loaded).toBeDefined();
  expect(loaded?.scale.y).toBeCloseTo(0.62);
  active.setHologramMode(true, '#fb7185');
  expect(material.opacity).toBe(0.48);
  active.setHologramMode(false);
  active.setStatusTint('working');
  expect(material.depthWrite).toBe(true);
  active.dispose();
  expect(active.root.children).toEqual([]);
  geometry.dispose();
  material.dispose();
  gradient.dispose();
});

it('retains the procedural fallback when a cached GLB request rejects', async () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockRejectedValue(new Error('fixture unavailable'));
  const gradient = new THREE.DataTexture();
  const visual = createCharacterAdapter(gradient).spawn('fallback', preset);
  await Promise.resolve();
  await Promise.resolve();
  expect(() => {
    visual.playAction('walk');
    visual.update(0.1, { steppedRetro: true, reducedMotion: false });
  }).not.toThrow();
  expect(visual.root.children.length).toBeGreaterThan(0);
  visual.dispose();
  expect(visual.root.children).toEqual([]);
  gradient.dispose();
});
