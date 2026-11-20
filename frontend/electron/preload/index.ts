import { contextBridge, ipcRenderer } from 'electron';
import {
  IPC_CHANNELS,
  type DesktopBridge,
  type OAuthProviderId,
  type SignInInput,
  type SignUpInput,
} from '@contracts/index';

const bridge: DesktopBridge = {
  getDiagnostics: () => ipcRenderer.invoke(IPC_CHANNELS.GET_DIAGNOSTICS),
  auth: {
    getSession: () => ipcRenderer.invoke(IPC_CHANNELS.AUTH_GET_SESSION),
    getProviders: () => ipcRenderer.invoke(IPC_CHANNELS.AUTH_GET_PROVIDERS),
    signUp: (input: SignUpInput) => ipcRenderer.invoke(IPC_CHANNELS.AUTH_SIGN_UP, input),
    signIn: (input: SignInInput) => ipcRenderer.invoke(IPC_CHANNELS.AUTH_SIGN_IN, input),
    signInWithOAuth: (provider: OAuthProviderId) =>
      ipcRenderer.invoke(IPC_CHANNELS.AUTH_SIGN_IN_OAUTH, provider),
    signOut: () => ipcRenderer.invoke(IPC_CHANNELS.AUTH_SIGN_OUT),
  },
  window: {
    zoomIn: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_ZOOM_IN),
    zoomOut: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_ZOOM_OUT),
    zoomReset: () => ipcRenderer.invoke(IPC_CHANNELS.WINDOW_ZOOM_RESET),
  },
};

contextBridge.exposeInMainWorld('desktopBridge', bridge);
