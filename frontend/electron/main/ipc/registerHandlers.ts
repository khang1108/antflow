import { app, ipcMain } from 'electron';
import {
  IPC_CHANNELS,
  runtimeDiagnosticsSchema,
  type OAuthProviderId,
  type SignInInput,
  type SignUpInput,
} from '@contracts/index';
import {
  getBackendAuthProviders,
  getBackendAuthState,
  signInBackendAccount,
  signInWithBackendOAuth,
  signOutBackendAccount,
  signUpBackendAccount,
} from '../auth/backendAuthClient';

const MIN_ZOOM_FACTOR = 0.5;
const MAX_ZOOM_FACTOR = 2.0;
const ZOOM_STEP = 0.1;

function clampZoom(value: number): number {
  return Math.min(MAX_ZOOM_FACTOR, Math.max(MIN_ZOOM_FACTOR, Number(value.toFixed(2))));
}

export function registerIpcHandlers(): void {
  ipcMain.handle(IPC_CHANNELS.GET_DIAGNOSTICS, () => {
    return runtimeDiagnosticsSchema.parse({
      mode: 'electron',
      platform: process.platform,
      appVersion: app.getVersion(),
      persistenceMode: 'demo_local_storage',
      codexStatus: 'not_connected',
      githubStatus: 'not_connected',
    });
  });

  ipcMain.handle(IPC_CHANNELS.AUTH_GET_SESSION, () => getBackendAuthState());

  ipcMain.handle(IPC_CHANNELS.AUTH_GET_PROVIDERS, () => getBackendAuthProviders());

  ipcMain.handle(IPC_CHANNELS.AUTH_SIGN_UP, (_, input: SignUpInput) =>
    signUpBackendAccount(input),
  );

  ipcMain.handle(IPC_CHANNELS.AUTH_SIGN_IN, (_, input: SignInInput) =>
    signInBackendAccount(input),
  );

  ipcMain.handle(IPC_CHANNELS.AUTH_SIGN_IN_OAUTH, (_, provider: OAuthProviderId) =>
    signInWithBackendOAuth(provider),
  );

  ipcMain.handle(IPC_CHANNELS.AUTH_SIGN_OUT, () => signOutBackendAccount());

  ipcMain.handle(IPC_CHANNELS.WINDOW_ZOOM_IN, (event) => {
    const next = clampZoom(event.sender.getZoomFactor() + ZOOM_STEP);
    event.sender.setZoomFactor(next);
    return next;
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_ZOOM_OUT, (event) => {
    const next = clampZoom(event.sender.getZoomFactor() - ZOOM_STEP);
    event.sender.setZoomFactor(next);
    return next;
  });

  ipcMain.handle(IPC_CHANNELS.WINDOW_ZOOM_RESET, (event) => {
    event.sender.setZoomFactor(1.0);
    return 1.0;
  });
}
