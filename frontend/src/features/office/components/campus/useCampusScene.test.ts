import { afterEach, describe, expect, it, vi } from 'vitest';
import { campusBindings } from '../test-support/campusBindings';
import { useCampusScene } from './useCampusScene';

const fixture = vi.hoisted(() => ({
  effects: [] as { callback: () => (() => void) | undefined; deps: unknown[]; }[],
  order: [] as string[],
}));
const factories = vi.hoisted(() => ({
  cache: vi.fn(), resources: vi.fn(), bloom: vi.fn(), controls: vi.fn(),
  interactions: vi.fn(), resize: vi.fn(), projection: vi.fn(), animation: vi.fn(),
}));
vi.mock('react', () => ({
  useEffect: (callback: () => (() => void) | undefined, deps: unknown[]) => {
    fixture.effects.push({ callback, deps });
  },
}));
vi.mock('three', () => ({
  Timer: class {
    connect() { fixture.order.push('timer.connect'); }
    disconnect() { fixture.order.push('timer.disconnect'); }
    dispose() { fixture.order.push('timer.dispose'); }
  },
}));
vi.mock('./projectedStyle', () => ({ createProjectedStyleCache: factories.cache }));
vi.mock('./createCampusResources', () => ({ createCampusResources: factories.resources }));
vi.mock('./createCampusBloom', () => ({ createCampusBloom: factories.bloom }));
vi.mock('./createCampusControls', () => ({ createCampusControls: factories.controls }));
vi.mock('./createCampusInteractions', () => ({ createCampusInteractions: factories.interactions }));
vi.mock('./observeCampusResize', () => ({ observeCampusResize: factories.resize }));
vi.mock('./createCampusProjection', () => ({ createCampusProjection: factories.projection }));
vi.mock('./createCampusAnimation', () => ({ createCampusAnimation: factories.animation }));

function cleanup(name: string) {
  return () => fixture.order.push(name);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
  fixture.effects.length = 0;
  fixture.order.length = 0;
});

describe('useCampusScene lifecycle', () => {
  it('keeps initialization, animation registration, cleanup and dependency identity', () => {
    vi.stubGlobal('document', {});
    const container = { clientWidth: 1440, clientHeight: 900 } as HTMLDivElement;
    const canvas = { parentNode: { removeChild: cleanup('canvas.remove') } };
    const renderer = {
      setAnimationLoop: (value: unknown) => fixture.order.push(value ? 'loop.start' : 'loop.stop'),
      dispose: cleanup('renderer.dispose'), forceContextLoss: cleanup('renderer.forceContextLoss'),
    };
    const dispose = (name: string) => ({ dispose: cleanup(`${name}.dispose`) });
    const resources = {
      renderer, canvas, agentManager: dispose('agents'),
      campusScene: dispose('scene'), gradientMap: dispose('gradient')
    };
    factories.resources.mockImplementation(() => {
      fixture.order.push('resources');
      return resources;
    });
    const cache = { clear: cleanup('cache.clear') };
    factories.cache.mockReturnValue(cache);
    const bloom = { disposeBloomPipeline: cleanup('bloom.dispose') };
    factories.bloom.mockReturnValue(bloom);
    factories.controls.mockReturnValue(dispose('controls'));
    const interactions = { refreshCanvasRect: vi.fn(), isPointerDown: vi.fn(), dispose: cleanup('events.remove') };
    factories.interactions.mockReturnValue(interactions);
    factories.resize.mockReturnValue({ disconnect: cleanup('resize.disconnect') });
    const project = vi.fn();
    factories.projection.mockReturnValue(project);
    const animate = vi.fn();
    factories.animation.mockReturnValue(animate);
    const { cameraRefs, agentRefs, roomRefs } = campusBindings();
    const projectionRefs = { labelNodesRef: { current: new Map() }, roomBadgeNodesRef: { current: new Map() } };
    const focus = vi.fn(() => true);
    const bloomEnabledRef = { current: false };

    useCampusScene({ current: container }, [], cameraRefs, agentRefs, roomRefs, projectionRefs, bloomEnabledRef, focus);
    expect(fixture.effects).toHaveLength(1);
    expect(fixture.effects[0]!.deps).toEqual([focus]);
    const unmount = fixture.effects[0]!.callback();
    expect(factories.resources).toHaveBeenCalledWith(container, 1440, 900, 1.6, [], cameraRefs, agentRefs, roomRefs);
    expect(factories.interactions).toHaveBeenCalledWith(resources, cameraRefs, agentRefs, roomRefs, focus);
    expect(factories.projection).toHaveBeenCalledWith(roomRefs, agentRefs, projectionRefs, cache);
    const viewportSize = factories.animation.mock.calls[0]![8];
    expect(viewportSize).toEqual({ viewW: 1440, viewH: 900 });
    factories.resize.mock.calls[0]![4](800, 600);
    expect(viewportSize).toEqual({ viewW: 800, viewH: 600 });
    expect(factories.animation.mock.calls[0]![9]).toBe(project);
    expect(fixture.order).toEqual(['resources', 'timer.connect', 'loop.start']);

    unmount!();
    expect(fixture.order.slice(3)).toEqual([
      'loop.stop', 'timer.disconnect', 'timer.dispose', 'resize.disconnect', 'events.remove',
      'agents.dispose', 'scene.dispose', 'controls.dispose', 'bloom.dispose',
      'gradient.dispose', 'renderer.dispose', 'renderer.forceContextLoss', 'canvas.remove', 'cache.clear',
    ]);
    expect(cameraRefs.cameraRef.current).toBeNull();
    expect(cameraRefs.controlsRef.current).toBeNull();
    expect(agentRefs.agentManagerRef.current).toBeNull();
    expect(roomRefs.campusSceneRef.current).toBeNull();
  });

  it('does not allocate WebGL resources without a mounted container', () => {
    const { cameraRefs, agentRefs, roomRefs } = campusBindings();
    useCampusScene({ current: null }, [], cameraRefs, agentRefs, roomRefs,
      { labelNodesRef: { current: new Map() }, roomBadgeNodesRef: { current: new Map() } },
      { current: false }, vi.fn(() => false));
    expect(fixture.effects[0]!.callback()).toBeUndefined();
    expect(factories.resources).not.toHaveBeenCalled();
  });
});
