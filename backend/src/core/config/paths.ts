import path from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Resolves to `<repo>/backend` identically whether executed from `src/` (`tsx`/`vitest`)
 * or compiled `dist/` (`node dist/server.js`).
 */
export const BACKEND_ROOT_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);

export const BACKEND_SRC_DIR = path.join(BACKEND_ROOT_DIR, 'src');

export function resolveBackendSrcPath(...segments: string[]): string {
  return path.join(BACKEND_SRC_DIR, ...segments);
}
