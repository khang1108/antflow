import { useEffect, type RefObject } from 'react';
import type { OfficeViewportHandle } from '../components/CampusViewport3D';

export function useOfficeKeyboard(
  viewportRef: RefObject<OfficeViewportHandle | null>,
  setSelectedWorkerId: (id: string | null) => void,
) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (event.key === 'Escape') {
        setSelectedWorkerId(null);
        return;
      }
      if (!inEditable && (event.key === 'r' || event.key === 'R')) {
        viewportRef.current?.resetOverview();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
    // Component-owned refs/setters are stable; retain the original dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

}
