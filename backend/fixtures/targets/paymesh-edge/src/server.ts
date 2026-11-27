import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';

function loadSandboxEnvFile(): void {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const envPath = path.resolve(currentDir, '..', '.env.sandbox');
  if (existsSync(envPath)) {
    const content = readFileSync(envPath, 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = trimmed.slice(0, eqIdx).trim();
      const rawVal = trimmed.slice(eqIdx + 1).trim();
      const val = rawVal.replace(/^(['"])(.*)\1$/, '$2');
      if (key && process.env[key] === undefined) {
        process.env[key] = val;
      }
    }
  }

  process.env.PAYMESH_OFFLINE_MESH ??= '1';
  process.env.PAYMESH_LEDGER_URL ??= 'http://paymesh-ledger.internal:4112';
  process.env.PAYMESH_PARTNER_HUB_URL ??= 'http://paymesh-partner-hub.internal:4113';
}

loadSandboxEnvFile();

const app = createApp();
const port = Number(process.env.PORT ?? 4111);
const { address } = await app.listen({ port, host: '127.0.0.1' });
console.log(`paymesh-edge listening on ${address}`);
