import type { DesktopBridge } from '@contracts/ipc';

declare global {
  interface Window {
    desktopBridge?: DesktopBridge;
  }
}

export {};
