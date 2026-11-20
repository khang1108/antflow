import { runtimeDiagnosticsSchema, type RuntimeDiagnostics } from '@contracts/index';

export async function getRuntimeDiagnostics(): Promise<RuntimeDiagnostics> {
  if (window.desktopBridge) {
    const result = await window.desktopBridge.getDiagnostics();
    return runtimeDiagnosticsSchema.parse(result);
  }

  return runtimeDiagnosticsSchema.parse({
    mode: 'browser_preview',
    platform: navigator.platform || 'linux',
    appVersion: '0.2.0-preview',
    persistenceMode: 'demo_local_storage',
    codexStatus: 'not_connected',
    githubStatus: 'not_connected',
  });
}

function setBrowserZoom(): number {
  if (typeof document !== 'undefined') {
    document.documentElement.style.zoom = '';
  }
  return 1;
}

export async function zoomInWindow(): Promise<number> {
  if (window.desktopBridge?.window) {
    return window.desktopBridge.window.zoomIn();
  }
  return setBrowserZoom();
}

export async function zoomOutWindow(): Promise<number> {
  if (window.desktopBridge?.window) {
    return window.desktopBridge.window.zoomOut();
  }
  return setBrowserZoom();
}

export async function resetZoomWindow(): Promise<number> {
  if (window.desktopBridge?.window) {
    return window.desktopBridge.window.zoomReset();
  }
  return setBrowserZoom();
}
