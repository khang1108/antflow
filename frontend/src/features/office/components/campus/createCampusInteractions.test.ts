import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { campusBindings } from '../test-support/campusBindings';
import { createCampusInteractions } from './createCampusInteractions';
import type { CampusResources } from './createCampusResources';

function setup() {
  const target = new EventTarget();
  const canvas = Object.assign(target, {
    style: { cursor: 'grab' },
    getBoundingClientRect: vi.fn(() => ({ left: 10, top: 20, width: 200, height: 100 })),
  });
  const add = vi.spyOn(canvas, 'addEventListener');
  const remove = vi.spyOn(canvas, 'removeEventListener');
  const pick = vi.fn<(x: number, y: number, camera: THREE.Camera) => string | null>(() => 'run-1');
  const resources = {
    canvas, camera: new THREE.OrthographicCamera(), agentManager: { pickWorkerAtNdc: pick },
  } as unknown as CampusResources;
  const { cameraRefs, agentRefs, roomRefs } = campusBindings();
  const hover = vi.fn();
  const select = vi.fn();
  agentRefs.onHoverWorkerRef.current = hover;
  agentRefs.onSelectWorkerRef.current = select;
  const focus = vi.fn(() => true);
  const interactions = createCampusInteractions(resources, cameraRefs, agentRefs, roomRefs, focus);
  const fire = (type: string, values = {}) => canvas.dispatchEvent(Object.assign(new Event(type), {
    clientX: 110, clientY: 70, button: 0, buttons: 0, ...values,
  }));
  return { canvas, add, remove, pick, cameraRefs, agentRefs, hover, select, focus, interactions, fire };
}

afterEach(() => vi.restoreAllMocks());

describe('createCampusInteractions', () => {
  it('preserves pointer hover throttling, NDC conversion and cursor states', () => {
    const ctx = setup();
    const clock = vi.spyOn(performance, 'now').mockReturnValue(100);
    ctx.fire('pointermove');
    expect(ctx.pick).toHaveBeenCalledWith(0, 0, expect.any(THREE.Camera));
    expect(ctx.hover).toHaveBeenCalledWith('run-1');
    expect(ctx.canvas.style.cursor).toBe('pointer');
    clock.mockReturnValue(110);
    ctx.fire('pointermove');
    expect(ctx.pick).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(128);
    ctx.agentRefs.hoveredIdRef.current = 'run-1';
    ctx.fire('pointermove');
    expect(ctx.pick).toHaveBeenCalledTimes(2);
    expect(ctx.hover).toHaveBeenCalledTimes(1);
    ctx.fire('pointermove', { buttons: 1 });
    expect(ctx.canvas.style.cursor).toBe('grabbing');
    expect(ctx.pick).toHaveBeenCalledTimes(2);
    ctx.fire('pointerleave');
    expect(ctx.hover).toHaveBeenLastCalledWith(null);
    expect(ctx.canvas.style.cursor).toBe('grab');
  });

  it('keeps the 5px click threshold, selection/focus and tween interruptions', () => {
    const ctx = setup();
    ctx.cameraRefs.focusTweenRef.current = { targetPos: new THREE.Vector3(), targetZoom: 2 };
    ctx.fire('pointerdown');
    expect(ctx.cameraRefs.focusTweenRef.current).toBeNull();
    ctx.fire('pointerup', { clientX: 113, clientY: 74 });
    expect(ctx.select).toHaveBeenCalledWith('run-1');
    expect(ctx.focus).toHaveBeenCalledWith('run-1');
    ctx.pick.mockReturnValue(null);
    ctx.fire('pointerdown');
    ctx.fire('pointerup');
    expect(ctx.select).toHaveBeenLastCalledWith(null);
    ctx.select.mockClear();
    ctx.fire('pointerdown');
    ctx.fire('pointerup', { clientX: 116 });
    expect(ctx.select).not.toHaveBeenCalled();
    ctx.fire('pointerdown', { button: 2 });
    ctx.fire('pointerup', { button: 2 });
    expect(ctx.select).not.toHaveBeenCalled();
    ctx.cameraRefs.focusTweenRef.current = { targetPos: new THREE.Vector3(), targetZoom: 2 };
    ctx.fire('wheel');
    expect(ctx.cameraRefs.focusTweenRef.current).toBeNull();
  });

  it('removes exactly the registered handlers, including passive wheel interruption', () => {
    const ctx = setup();
    expect(ctx.add.mock.calls.map(([name]) => name)).toEqual([
      'pointerdown', 'pointermove', 'pointerup', 'pointerleave', 'dblclick', 'wheel',
    ]);
    expect(ctx.add.mock.calls[5]![2]).toEqual({ passive: true });
    ctx.interactions.dispose();
    expect(ctx.remove.mock.calls.map(([name, handler]) => [name, handler])).toEqual(
      ctx.add.mock.calls.map(([name, handler]) => [name, handler]),
    );
  });
});
