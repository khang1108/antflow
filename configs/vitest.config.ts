import { createRequire } from 'node:module';
import { resolve } from 'node:path';

const frontendDir = resolve(import.meta.dirname, '../frontend');
const require = createRequire(resolve(frontendDir, 'package.json'));
const { defineConfig } = require('vitest/config');

export default defineConfig({
  resolve: {
    alias: {
      '@': frontendDir,
      '@domain': resolve(frontendDir, 'packages/domain'),
      '@contracts': resolve(frontendDir, 'packages/contracts'),
    },
  },
  test: {
    environment: 'node',
    include: [
      'packages/**/*.test.ts',
      'app/**/*.test.ts',
      'features/**/*.test.ts',
      'shared/**/*.test.ts',
      'electron/**/*.test.ts',
    ],
  },
});
