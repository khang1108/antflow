import { useEffect } from 'react';
import {
  resetZoomWindow,
  zoomInWindow,
  zoomOutWindow,
} from '@/shared/bridge/desktopClient';
import { useShortcut } from '@/shared/shortcuts';

const hasDesktopWindowBridge = (): boolean =>
  typeof window !== 'undefined' && Boolean(window.desktopBridge?.window);

export function WindowShortcuts() {
  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.style.zoom = '';
    }
  }, []);

  useShortcut({
    id: 'window.zoomIn',
    keys: ['Mod+=', 'Mod+Shift+=', 'Mod+Shift++'],
    label: 'Zoom In',
    description: 'Increase interface zoom level by 10%',
    category: 'General',
    scope: 'global',
    allowInInput: true,
    when: hasDesktopWindowBridge,
    handler: () => {
      void zoomInWindow();
    },
  });

  useShortcut({
    id: 'window.zoomOut',
    keys: ['Mod+-', 'Mod+Shift+-'],
    label: 'Zoom Out',
    description: 'Decrease interface zoom level by 10%',
    category: 'General',
    scope: 'global',
    allowInInput: true,
    when: hasDesktopWindowBridge,
    handler: () => {
      void zoomOutWindow();
    },
  });

  useShortcut({
    id: 'window.zoomReset',
    keys: 'Mod+0',
    label: 'Reset Zoom',
    description: 'Reset interface zoom level to 100%',
    category: 'General',
    scope: 'global',
    allowInInput: true,
    when: hasDesktopWindowBridge,
    handler: () => {
      void resetZoomWindow();
    },
  });

  return null;
}
