import { BASE_FRUSTUM_HEIGHT } from './constants';
import type { CampusResources } from './createCampusResources';
import type { CampusBloom } from './createCampusBloom';

export function observeCampusResize(
  container: HTMLDivElement, { camera, renderer }: CampusResources, bloom: CampusBloom,
  refreshCanvasRect: () => void, onSize: (width: number, height: number) => void,
) {
  const resizeObserver = new ResizeObserver((entries) => {
    const entry = entries[0];
    const safeW = Math.max(
      64,
      Math.floor(entry ? entry.contentRect.width : container.clientWidth),
    );
    const safeH = Math.max(
      64,
      Math.floor(entry ? entry.contentRect.height : container.clientHeight),
    );
    onSize(safeW, safeH);
    const nextAspect = safeW / safeH;

    camera.left = (-BASE_FRUSTUM_HEIGHT * nextAspect) / 2;
    camera.right = (BASE_FRUSTUM_HEIGHT * nextAspect) / 2;
    camera.top = BASE_FRUSTUM_HEIGHT / 2;
    camera.bottom = -BASE_FRUSTUM_HEIGHT / 2;
    camera.updateProjectionMatrix();

    const nextDpr = Math.min(window.devicePixelRatio || 1, 1.5);
    renderer.setPixelRatio(nextDpr);
    renderer.setSize(safeW, safeH, false);
    bloom.resize(safeW, safeH, nextDpr);
    refreshCanvasRect();
  });
  resizeObserver.observe(container);

  return resizeObserver;
}
