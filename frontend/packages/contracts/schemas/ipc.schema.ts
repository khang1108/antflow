import { z } from 'zod';

export const runtimeDiagnosticsSchema = z.object({
  mode: z.enum(['electron', 'browser_preview']),
  platform: z.string().min(1),
  appVersion: z.string().min(1),
  persistenceMode: z.enum(['demo_local_storage', 'sqlite']),
  codexStatus: z.enum(['not_connected', 'connected', 'error']),
  githubStatus: z.enum(['not_connected', 'connected', 'error']),
});

export type RuntimeDiagnostics = z.infer<typeof runtimeDiagnosticsSchema>;
