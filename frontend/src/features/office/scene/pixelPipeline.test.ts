import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { PixelRenderPipeline } from './pixelPipeline';
import { applyPixelCameraFrustum } from './pipeline/applyPixelCameraFrustum';

function cameraPipeline(onUpdate = () => {}) {
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 4, 96);
  camera.position.set(28, 23, 28);
  const controls = { target: new THREE.Vector3(), update: vi.fn(onUpdate) };
  const pipeline = Object.create(PixelRenderPipeline.prototype) as PixelRenderPipeline;
  Object.assign(
    pipeline,
    { camera, controls, focusTween: null, reducedMotion: false },
  );
  return { camera, controls, pipeline };
}

describe('PixelRenderPipeline camera extraction', () => {
  it('retains exponential focus damping and camera offset', () => {
    const { camera, controls, pipeline } = cameraPipeline();
    pipeline.focusWorldPoint(40, -40);
    pipeline.update(0.1);
    const alpha = 1 - Math.exp(-0.1 * 5.2);
    expect(controls.target.x).toBeCloseTo(12 * alpha);
    expect(controls.target.z).toBeCloseTo(-8 * alpha);
    expect(camera.position.x - controls.target.x).toBeCloseTo(28);
    expect(camera.position.z - controls.target.z).toBeCloseTo(28);
    expect(camera.zoom).toBeCloseTo(1 + 0.45 * alpha);
    expect(controls.update).toHaveBeenCalledWith(0.1);
    expect(pipeline.isFocusTweenActive()).toBe(true);
  });

  it('does not overwrite a new focus requested by a controls update event', () => {
    const state = cameraPipeline(() => state.pipeline.focusWorldPoint(3, 4));
    state.pipeline.update(0.1);
    expect(state.pipeline.isFocusTweenActive()).toBe(true);
    state.controls.update.mockImplementation(() => {});
    state.pipeline.update(0.1);
    const alpha = 1 - Math.exp(-0.1 * 5.2);
    expect(state.controls.target.x).toBeCloseTo(3 * alpha);
    expect(state.controls.target.z).toBeCloseTo(4 * alpha);
  });

  it('retains target bounds and reduced-motion instant focus', () => {
    const { camera, controls, pipeline } = cameraPipeline();
    controls.target.set(15, 2, -10);
    pipeline.update(0);
    expect(controls.target.toArray()).toEqual([12, 0, -8]);
    expect(camera.position.toArray()).toEqual([25, 23, 30]);
    pipeline.setReducedMotion(true);
    pipeline.focusWorldPoint(2, 3);
    expect(controls.target.toArray()).toEqual([2, 0, 3]);
    expect(camera.zoom).toBe(1.45);
    expect(pipeline.isFocusTweenActive()).toBe(false);
  });

  it('retains the desktop horizontal frustum bias threshold', () => {
    const camera = new THREE.OrthographicCamera();
    applyPixelCameraFrustum(camera, 1024, 16 / 9, 0.2);
    const halfWidth = (19.5 / 2) * (16 / 9);
    expect(camera.left).toBeCloseTo(-halfWidth * 1.2);
    expect(camera.right).toBeCloseTo(halfWidth * 0.8);
    applyPixelCameraFrustum(camera, 1023, 16 / 9, 0.2);
    expect(camera.left).toBeCloseTo(-halfWidth);
    expect(camera.right).toBeCloseTo(halfWidth);
  });
});
