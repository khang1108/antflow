import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const frontendDir = resolve(import.meta.dirname, '../frontend');
const require = createRequire(resolve(frontendDir, 'package.json'));
const { defineConfig } = require('vitest/config');

export default defineConfig({
  resolve: {
    alias: {
      '@': resolve(frontendDir, 'src'),
      '@domain': resolve(frontendDir, 'src/domain'),
      '@contracts': resolve(frontendDir, 'src/contracts'),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
});
