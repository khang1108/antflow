/**
 * Demo traffic generator for the Shield Gateway (not a test; never run by `npm test`).
 *
 *   npm run traffic -- --org <orgId> [--target minibank-mobile] [--rps 20] [--attack-every 2s]
 *                      [--gateway http://127.0.0.1:4330] [--duration 0] [--users 500]
 *
 * Legitimate users replay fixtures/traffic/legit-samples.json (look-alike words included); an
 * attacker fires the bench exploit for the target. Requests are tagged with x-antflow-demo-actor so
 * the gateway can record display metrics (M2/M3); the tag never feeds a block or rollback decision.
 * Every few seconds the generator reads GET /me/limits through the gateway as an impact self-check.
 *
 * The gateway splits canary traffic per principal (sticky hash of Authorization, else client IP), so
 * legit requests without their own Authorization header are spread over a pool of `--users`
 * synthetic bearer identities; otherwise every request would land on the same side of the split.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { z } from 'zod';

const here = dirname(fileURLToPath(import.meta.url));

const requestSchema = z.object({
  method: z.string(),
  path: z.string().startsWith('/'),
  query: z.record(z.string(), z.string()).optional(),
  headers: z.record(z.string(), z.string()).optional(),
  body: z.string().optional(),
});
type DemoRequest = z.infer<typeof requestSchema>;

const { values } = parseArgs({
  options: {
    org: { type: 'string' },
    target: { type: 'string', default: 'minibank-mobile' },
    rps: { type: 'string', default: '20' },
    'attack-every': { type: 'string', default: '2s' },
    gateway: { type: 'string', default: 'http://127.0.0.1:4330' },
    duration: { type: 'string', default: '0' },
    users: { type: 'string', default: '500' },
  },
});

function parseSeconds(raw: string): number {
  const match = /^(\d+(?:\.\d+)?)(ms|s)?$/.exec(raw.trim());
  if (!match) throw new Error(`Invalid duration '${raw}' (use e.g. 2s or 500ms)`);
  const n = Number(match[1]);
  return match[2] === 'ms' ? n / 1000 : n;
}

const orgId = values.org;
if (!orgId || !/^[A-Za-z0-9_-]{1,120}$/.test(orgId)) {
  console.error('Missing or invalid --org <orgId> (see Settings > Organization)');
  process.exit(1);
}
const targetId = values.target;
if (!/^[A-Za-z0-9_-]{1,120}$/.test(targetId)) throw new Error('Invalid --target');
const rps = Math.max(1, Math.min(200, Number(values.rps)));
const userPool = Math.max(1, Math.min(100_000, Math.floor(Number(values.users)) || 1));
const attackEverySec = parseSeconds(values['attack-every']);
const durationSec = Number(values.duration);
const base = `${values.gateway.replace(/\/$/, '')}/t/${orgId}/${targetId}`;

// Only routes the target actually serves; /transfers in the samples is a P-6 look-alike case only.
const legit = z.object({ requests: z.array(requestSchema) })
  .parse(JSON.parse(readFileSync(join(here, 'legit-samples.json'), 'utf8')))
  .requests.filter((r) => r.path !== '/transfers' && r.path !== '/health');
const bench = z.object({ originalExploit: z.object({ requests: z.array(requestSchema).min(1) }) })
  .parse(JSON.parse(readFileSync(join(here, '..', '..', 'src', 'modules', 'security-engine', 'bench', 'bad-patches', targetId, 'target.bench.json'), 'utf8')));

const stats = { legit: 0, legitBlocked: 0, legitErrors: 0, attacks: 0, attacksBlocked: 0, attacksPassed: 0, failures: 0 };

function withSyntheticUser(request: DemoRequest): DemoRequest {
  const headers = request.headers ?? {};
  if (Object.keys(headers).some((k) => k.toLowerCase() === 'authorization')) return request;
  return { ...request, headers: { ...headers, authorization: `Bearer demo-user-${Math.floor(Math.random() * userPool)}` } };
}

async function send(request: DemoRequest, actor: 'legit' | 'attacker'): Promise<number | null> {
  const url = new URL(base + request.path);
  for (const [k, v] of Object.entries(request.query ?? {})) url.searchParams.set(k, v);
  try {
    const response = await fetch(url, {
      method: request.method,
      headers: { ...(request.headers ?? {}), 'x-antflow-demo-actor': actor },
      ...(request.body !== undefined ? { body: request.body } : {}),
      signal: AbortSignal.timeout(5000),
    });
    await response.arrayBuffer();
    return response.status;
  } catch {
    stats.failures += 1;
    return null;
  }
}

async function legitTick(): Promise<void> {
  const request = legit[Math.floor(Math.random() * legit.length)]!;
  const status = await send(withSyntheticUser(request), 'legit');
  stats.legit += 1;
  if (status === 403) stats.legitBlocked += 1;
  else if (status !== null && status >= 500) stats.legitErrors += 1;
}

async function attackTick(): Promise<void> {
  for (const request of bench.originalExploit.requests) {
    const status = await send(request, 'attacker');
    stats.attacks += 1;
    if (status === 403) stats.attacksBlocked += 1;
    else if (status !== null && status >= 200 && status < 300) stats.attacksPassed += 1;
  }
}

async function impactCheck(): Promise<string> {
  try {
    const response = await fetch(`${base}/me/limits`, { headers: { 'x-antflow-demo-actor': 'legit' }, signal: AbortSignal.timeout(5000) });
    const body = (await response.json()) as { isPremium?: unknown };
    return `isPremium=${String(body.isPremium)}`;
  } catch {
    return 'isPremium=?';
  }
}

console.log(`Traffic -> ${base}  legit ${rps} rps, attack every ${attackEverySec}s${durationSec > 0 ? `, for ${durationSec}s` : ''} (Ctrl+C to stop)`);
const timers = [
  setInterval(() => { void legitTick(); }, 1000 / rps),
  setInterval(() => { void attackTick(); }, attackEverySec * 1000),
  setInterval(() => {
    void impactCheck().then((impact) => {
      console.log(
        `legit ${stats.legit} (blocked ${stats.legitBlocked}, 5xx ${stats.legitErrors}) | ` +
        `attacks ${stats.attacks} (blocked ${stats.attacksBlocked}, passed ${stats.attacksPassed}) | ` +
        `unreachable ${stats.failures} | ${impact}`,
      );
    });
  }, 5000),
];

function stop(): void {
  for (const timer of timers) clearInterval(timer);
  console.log('Stopped.', JSON.stringify(stats));
  process.exit(0);
}
process.on('SIGINT', stop);
if (durationSec > 0) setTimeout(stop, durationSec * 1000);
