import { resolve } from 'node:path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const frontendDir = resolve(__dirname, '..');

const sharedAliases = {
  '@domain': resolve(frontendDir, 'packages/domain'),
  '@contracts': resolve(frontendDir, 'packages/contracts'),
};

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: sharedAliases,
    },
    build: {
      outDir: resolve(__dirname, 'dist/main'),
      rollupOptions: {
        external: ['electron'],
        input: {
          index: resolve(__dirname, 'main/index.ts'),
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: sharedAliases,
    },
    build: {
      outDir: resolve(__dirname, 'dist/preload'),
      rollupOptions: {
        external: ['electron'],
        input: {
          index: resolve(__dirname, 'preload/index.ts'),
        },
      },
    },
  },
  renderer: {
    root: frontendDir,
    resolve: {
      alias: {
        ...sharedAliases,
        '@': frontendDir,
      },
    },
    plugins: [react(), tailwindcss()],
    build: {
      outDir: resolve(__dirname, 'dist/renderer'),
      rollupOptions: {
        input: {
          index: resolve(frontendDir, 'index.html'),
        },
      },
    },
  },
});
