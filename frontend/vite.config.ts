import { resolve } from 'node:path';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function requireEnv(env: Record<string, string>, key: string): string {
  const value = env[key]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, __dirname, '');
  const backendOrigin = requireEnv(env, 'VITE_BACKEND_ORIGIN');
  const port = Number(requireEnv(env, 'PORT'));
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`Invalid PORT environment variable: ${env.PORT}`);
  }

  return {
    root: __dirname,
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src'),
        '@domain': resolve(__dirname, 'src/domain'),
        '@contracts': resolve(__dirname, 'src/contracts'),
      },
    },
    plugins: [react(), tailwindcss()],
    server: {
      host: '127.0.0.1',
      port,
      strictPort: false,
      proxy: {
        '/api': {
          target: backendOrigin,
          changeOrigin: true,
        },
        '/health': {
          target: backendOrigin,
          changeOrigin: true,
        },
      },
    },
    build: {
      outDir: resolve(__dirname, 'dist'),
      emptyOutDir: true,
    },
  };
});
