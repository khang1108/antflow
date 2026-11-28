import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildApp } from './app.ts';

function loadEnvSandbox(): void {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const envPath = path.resolve(currentDir, '../.env.sandbox');
  if (existsSync(envPath)) {
    const lines = readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIndex = line.indexOf('=');
      if (eqIndex <= 0) continue;
      const key = line.slice(0, eqIndex).trim();
      const val = line.slice(eqIndex + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }

  process.env.PAYMESH_OFFLINE_MESH ??= '1';
}

loadEnvSandbox();

const port = Number(process.env.PORT ?? 4112);
const host = '127.0.0.1';

const app = buildApp();
const url = await app.listen({ port, host });
console.log(`paymesh-ledger listening on ${url}`);
