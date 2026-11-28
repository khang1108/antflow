import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function requireEnv(env: Record<string, string>, key: string): string {
  const value = env[key]?.trim();
  if (!value) {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return value;
}

const LANDING_BENCHMARKS_ID = 'virtual:landing-benchmarks';
const LANDING_BENCHMARKS_RESOLVED_ID = `\0${LANDING_BENCHMARKS_ID}`;
const LANDING_BENCHMARKS_FILE = resolve(
  __dirname,
  '../docs/benchmarks/agent-harness-v2/ab-results.json',
);

/**
 * Exposes docs/benchmarks/agent-harness-v2/ab-results.json to the landing page
 * as `virtual:landing-benchmarks`, read at build time. Per-trial `records` are
 * dropped so the bundle only carries the aggregate figures; the landing page
 * validates the shape with Zod (see features/landing/landingBenchmarks.ts).
 */
function landingBenchmarksPlugin(): Plugin {
  return {
    name: 'antflow-landing-benchmarks',
    resolveId(id) {
      return id === LANDING_BENCHMARKS_ID ? LANDING_BENCHMARKS_RESOLVED_ID : undefined;
    },
    load(id) {
      if (id !== LANDING_BENCHMARKS_RESOLVED_ID) return undefined;
      this.addWatchFile(LANDING_BENCHMARKS_FILE);
      const raw: unknown = JSON.parse(readFileSync(LANDING_BENCHMARKS_FILE, 'utf8'));
      const stripped = JSON.stringify(raw, (key, value: unknown) =>
        key === 'records' || key === 'datasets' ? undefined : value,
      );
      return `export default ${stripped};`;
    },
  };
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
    plugins: [react(), tailwindcss(), landingBenchmarksPlugin()],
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
