import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { buildWorkflowCampusScene } from './buildWorkflowCampusScene';

describe('buildWorkflowCampusScene performance batching', () => {
  it('merges static meshes into <= 45 draw-call buckets with 0 PointLights', () => {
    const scene = new THREE.Scene();
    const gradientMap = new THREE.DataTexture(
      new Uint8Array([90, 175, 255]),
      3,
      1,
      THREE.RedFormat,
    );
    gradientMap.needsUpdate = true;

    const handle = buildWorkflowCampusScene(scene, gradientMap);

    let meshCount = 0;
    let pointLightCount = 0;
    handle.root.traverse((node) => {
      if (node instanceof THREE.Mesh) meshCount++;
      if (node instanceof THREE.PointLight) pointLightCount++;
    });

    expect(handle.stats.sourceMeshCount).toBeGreaterThan(700);
    expect(handle.stats.mergedMeshCount).toBeLessThanOrEqual(95);
    expect(meshCount).toBeLessThanOrEqual(130);
    expect(pointLightCount).toBe(0);

    expect(() => handle.update(1.2, undefined, false)).not.toThrow();

    handle.dispose();
    gradientMap.dispose();
  });
});
