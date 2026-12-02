import { afterEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { buildModernTechOfficeScene, buildServicePodScene } from './officeGeometry';
import { buildWorkflowCampusScene } from './buildWorkflowCampusScene';
import { buildCampusConduitsAndFloor, type CampusIslandPlacement } from './campusConduits';
import type { CrossServiceLink } from '@/shared/api/fleetGraphApi';
import { sceneFingerprint } from './testing/sceneFingerprint';

// Captured from the unmodified 79accf6 builders, before extraction.
const scenarios = [
  ['office', buildModernTechOfficeScene,
    'fd2c1f641d87afe764427d2b209b13270792667cd7b3c1210ec0e24aeac0bfd9'],
  ['pod', buildServicePodScene,
    '12250a7efe3a7011fa168486a44e93571d4e50cace594558ab3072644177026e'],
  ['campus', buildWorkflowCampusScene,
    '640872265084a3314af8d4ef8fd828074c6c17956f67855f4733a89c42403c66'],
] as const;

afterEach(() => vi.unstubAllGlobals());

it.each(scenarios)(
  'preserves the %s geometry, materials, transforms and resource sharing',
  async (_name, build, expected) => {
    vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
    const gradient = new THREE.DataTexture(
      new Uint8Array([168, 218, 255]), 3, 1, THREE.RedFormat,
    );
    const scene = new THREE.Scene();
    const handle = build(scene, gradient);
    expect(await sceneFingerprint(scene)).toBe(expected);
    handle.dispose();
    expect(scene.children).toEqual([]);
    gradient.dispose();
  },
);

it('preserves empty-campus conduit ground and shared hardware disposal', async () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  const gradient = new THREE.DataTexture();
  const handle = buildCampusConduitsAndFloor([], [], gradient);
  expect(await sceneFingerprint(handle.root)).toBe(
    'd2c7d0dc506f70bd76e83dc4a8d9f4b130f8c626d9838e7b9109ea0eea4e4a09',
  );
  handle.update(2.5);
  handle.dispose();
  expect(handle.root.children).toEqual([]);
  gradient.dispose();
});

it('preserves active island hardware, PCB routes, service arcs and pulsing materials', async () => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  const placements: CampusIslandPlacement[] = [
    {
      dept: { id: 'hq', name: 'HQ', kind: 'fleet_command', status: 'active', workers: [] },
      x: 0, z: -24,
    },
    {
      dept: {
        id: 'a', name: 'A', kind: 'repo_department', status: 'active', targetId: 'ta', workers: [],
      },
      x: -20, z: 20,
    },
    {
      dept: {
        id: 'b', name: 'B', kind: 'repo_department', status: 'negotiating', targetId: 'tb', workers: [],
      },
      x: 20, z: 20,
    },
  ];
  const links: CrossServiceLink[] = [{
    producerServiceId: 'ta', consumerServiceId: 'tb', protocol: 'http',
    channelName: 'channel', source: 'static_ast', confidence: 'EXTRACTED',
  }];
  const gradient = new THREE.DataTexture();
  const handle = buildCampusConduitsAndFloor(placements, links, gradient);
  handle.update(3.7);
  expect(await sceneFingerprint(handle.root)).toBe(
    '51e1604828caafb0a9901fe8e953c3220c570a405994abe7e0334461724645d5',
  );
  expect(handle.midpointAnchors).toHaveLength(1);
  expect(handle.midpointAnchors[0]).toMatchObject({
    id: 'ta->tb:http:0', label: 'HTTP', active: true,
  });
  handle.dispose();
  expect(handle.root.children).toEqual([]);
  gradient.dispose();
});
