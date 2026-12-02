import { afterEach, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { CHARACTER_VISUAL_PRESETS } from '../model/tokens';
import { createCharacterAdapter } from './characterAdapter';
import { sceneFingerprint } from './testing/sceneFingerprint';

// Captured from the unmodified 79accf6 character adapter, before extraction.
const expected: Record<string, readonly string[]> = {
  'office-char-01': [
    '88e3563f6a5351b92a4fe1253a1f29822e614307fd2fd28ca039391a0f6185f6',
    'e960cc6166868b7f13f800fa24e871c72a02dec52be730bf39e7dbe51e776c03',
  ],
  'office-char-02': [
    '9cf57fa896a2aef0ae23a45beac2e0c5c06cd2e641c3f51cd31995d7b6184765',
    '02fbce56831e4aa5a128edb4b62e15ee21bf69bc034afe2e312ee1a9ad2cdc5f',
  ],
  'office-char-03': [
    '0c90af33c55dbcaf65ed40801485ffcde45705816f4ea7ac25b43d1aa3f2b55f',
    'c37252c3a2f9765a6bc425efa4bee05147313498ddf085dac889013132fcecaa',
  ],
  'office-char-04': [
    'ba3ce8ffbd46f92e8f2e707d8db57c0d3950254585094c57826ff4b08b1fb2eb',
    'b9ddae56b031c520e2b1bf3e64d5c6416929c83ae15b0871b1fc6ed307cbd278',
  ],
  'office-char-05': [
    'fe53b78833110f98d517f15a346978c7e955b51280a01d99ddf4fbd3bc60dea3',
    'b0a3a9c3356b1709d44c115e4c5019d959c43ec09a42c802b3ab89e06a7e7dde',
  ],
  'office-char-06': [
    '8a7d440549ac50aab05827ee45fd923d9626335d7ca75ba100c1dde74f860a30',
    'a1be5ec1107ee6ebaa465bfc8ce18a95410237ad7c49efd323212a6f4e046a03',
  ],
  'office-char-07': [
    'ee1dd53f5889b8e461beeda08cd67b39532e9a4ab94ab6db165ba8b49bc2735d',
    '826ed7b3be476e9df30c901901cc94e70a134e792aa71df51163a211beb58aa8',
  ],
  'office-char-08': [
    'd6513edbd90f5ed3f25646db01772c5e9a11818498c2eb8697c3e42b800c6ece',
    '25969c7b7c5a5f734283124983f34bbd807cede30c52bb191f2f534c11a67f3a',
  ],
  'office-char-09': [
    'f64aba1555ab3a18e4fb048dc00ab10e021dadf2c57344562a83e697c059970f',
    '89b4b344eeb657d5c6b89a88c7ca8c3793b69d374975eeb3461909d93b241923',
  ],
  'office-char-10': [
    '4fd0756ca0a900dfaed3e539c731b3da73bb760e1b8c8bf545ea2e01a54a38e8',
    '0f97541ca1fe6cc1a71448324fcaa88d2dc370db739a6245deb0cb5e6a428344',
  ],
};

afterEach(() => vi.unstubAllGlobals());

it.each(CHARACTER_VISUAL_PRESETS)('preserves procedural rig and action/hologram states for $characterId', async (source) => {
  vi.stubGlobal('document', { createElement: () => ({ getContext: () => null }) });
  const gradient = new THREE.DataTexture(new Uint8Array([168, 218, 255]), 3, 1, THREE.RedFormat);
  const preset = { ...source, glbUrl: undefined };
  const visual = createCharacterAdapter(gradient).spawn('agent', preset, { castShadows: false });
  const fingerprints: string[] = [];
  const instance = visual;
  instance.setTransform(2, 0.28, -1, 0.5);
  instance.setBodyScale(1.1, 0.9, 1);
  instance.setSelected(true);
  instance.setHovered(true);
  instance.setStatusTint('working');
  for (const action of ['idle', 'walk', 'sit', 'work', 'talk'] as const) {
    instance.playAction(action, { speed: 1.05 });
    instance.update(0.25, { steppedRetro: true, reducedMotion: false });
  }
  instance.setHologramMode(true, '#fb7185');
  instance.update(0.5, { steppedRetro: false, reducedMotion: false });
  instance.update(0.1, { steppedRetro: true, reducedMotion: true });
  const label = instance.getLabelWorldPosition(new THREE.Vector3());
  expect(label.y).toBeCloseTo(1.94);
  fingerprints.push(await sceneFingerprint(instance.root));
  instance.setHologramMode(false);
  instance.setStatusTint('error');
  instance.update(0.1, { steppedRetro: false, reducedMotion: false });
  fingerprints.push(await sceneFingerprint(instance.root));
  instance.dispose();
  expect(instance.root.children).toEqual([]);
  expect(fingerprints).toEqual(expected[source.characterId]);
  gradient.dispose();
});
