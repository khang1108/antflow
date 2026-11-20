import type {
  AuthProvidersResponse,
  AuthSession,
  AuthStateResponse,
  OAuthProviderId,
  SignInInput,
  SignUpInput,
} from './schemas/auth.schema';
import type { RuntimeDiagnostics } from './schemas/ipc.schema';

export const IPC_CHANNELS = {
  GET_DIAGNOSTICS: 'studio:get-diagnostics',
  AUTH_GET_SESSION: 'auth:get-session',
  AUTH_GET_PROVIDERS: 'auth:get-providers',
  AUTH_SIGN_UP: 'auth:sign-up',
  AUTH_SIGN_IN: 'auth:sign-in',
  AUTH_SIGN_IN_OAUTH: 'auth:sign-in-oauth',
  AUTH_SIGN_OUT: 'auth:sign-out',
  WINDOW_ZOOM_IN: 'window:zoom-in',
  WINDOW_ZOOM_OUT: 'window:zoom-out',
  WINDOW_ZOOM_RESET: 'window:zoom-reset',
} as const;

export interface DesktopBridge {
  getDiagnostics: () => Promise<RuntimeDiagnostics>;
  auth: {
    getSession: () => Promise<AuthStateResponse>;
    getProviders: () => Promise<AuthProvidersResponse>;
    signUp: (input: SignUpInput) => Promise<AuthSession>;
    signIn: (input: SignInInput) => Promise<AuthSession>;
    signInWithOAuth: (provider: OAuthProviderId) => Promise<AuthSession>;
    signOut: () => Promise<void>;
  };
  window: {
    zoomIn: () => Promise<number>;
    zoomOut: () => Promise<number>;
    zoomReset: () => Promise<number>;
  };
}
