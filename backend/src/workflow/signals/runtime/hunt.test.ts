import { describe, expect, it } from 'vitest';
import { createDatabaseClient } from '../../../db/client';
import { organizations, trafficEvents } from '../../../db/schema';
import { createSecretRedactor, type SecretRedactor } from '../../../engine/guardrails/secretRedactor';
import { createGatewayControl, type RequestOutcome } from '../../../shield/gateway/gatewayControl';
import { compileRules, matchRules } from '../../../shield/gateway/ruleEngine';
import {
  buildRequestExcerpt,
  EXCERPT_MAX_BYTES,
  maskRequestText,
  parseRequestExcerpt,
  sliceRequest,
} from '../../../shield/gateway/requestExcerpt';
import { huntStoredEvents } from './hunt';
import type { GatewayRule } from '../../../contracts/incident';

const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyLTQyIn0.c2lnbmF0dXJlLXZhbHVl';
const SENSITIVE = {
  email: 'nguyen.van.a@example.vn',
  phone: '+84 912 345 678',
  phoneLocal: '0912345678',
  card: '4111 1111 1111 1111',
  jwt: JWT,
  bearer: 'opaqueBearerValue123456',
  password: 'hunter2-Secret!',
  apiKey: 'sk-ant-abcdefghijklmnop',
};

function slice(body: string, query = '', authorization?: string) {
  return sliceRequest({
    query,
    contentType: 'application/json',
    body: Buffer.from(body),
    authorization,
    clientIp: '10.0.0.7',
    salt: 'test-salt',
  });
}

describe('I-6 (redaction) — request excerpts never carry secrets or PII', () => {
  const redactor = createSecretRedactor(['org-known-secret-value']);

  it('masks token / email / phone / card / JWT / Authorization in body and query', () => {
    const body = JSON.stringify({
      email: SENSITIVE.email,
      phone: SENSITIVE.phone,
      card: SENSITIVE.card,
      note: `Authorization: Bearer ${SENSITIVE.bearer}`,
      password: SENSITIVE.password,
      nested: { access_token: SENSITIVE.jwt, apiKey: SENSITIVE.apiKey, otp: '123456' },
      memo: 'org-known-secret-value',
    });
    const query = `token=${SENSITIVE.bearer}&msisdn=${SENSITIVE.phoneLocal}&id_token=${SENSITIVE.jwt}&page=2`;
    const stored = buildRequestExcerpt(slice(body, query, `Bearer ${SENSITIVE.bearer}`), redactor);
    for (const value of [...Object.values(SENSITIVE), 'org-known-secret-value', '123456']) {
      expect(stored, value).not.toContain(value);
    }
    expect(stored).not.toMatch(/eyJ[A-Za-z0-9_-]{4,}\./);
    const excerpt = parseRequestExcerpt(stored);
    expect(excerpt).toMatchObject({ v: 1, contentType: 'application/json', bodyTruncated: false });
    expect(excerpt?.query).toContain('page=2');
    expect(excerpt?.principal).toMatch(/^[a-f0-9]{32}$/);
  });

  it('keeps attack bytes intact, so a signature still matches the stored excerpt', () => {
    const payload = '{"__proto__":{"isPremium":true},"constructor":{"prototype":{"admin":1}}}';
    expect(maskRequestText(payload)).toBe(payload);
    const excerpt = parseRequestExcerpt(buildRequestExcerpt(slice(payload), redactor));
    const rules = compileRules([
      {
        id: 'r1',
        kind: 'block_signature',
        method: null,
        path: '/me/preferences',
        matchers: [{ location: 'body', pattern: '__proto__' }],
        description: 'Block __proto__ in the preferences body',
      },
    ]);
    const view = { method: 'PATCH', path: '/me/preferences', query: '', headers: {}, body: Buffer.from(excerpt?.body ?? '') };
    expect(matchRules(rules, view)?.id).toBe('r1');
  });

  it('bounds the slice to 2 KB on the hot path and marks truncation', () => {
    const source = Buffer.from('x'.repeat(10_000));
    const raw = sliceRequest({ query: 'q='.padEnd(5000, 'a'), contentType: undefined, body: source, authorization: undefined, clientIp: '10.0.0.7', salt: 's' });
    expect(raw.body.length).toBe(EXCERPT_MAX_BYTES);
    expect(raw.query.length).toBe(EXCERPT_MAX_BYTES);
    expect(parseRequestExcerpt(buildRequestExcerpt(raw, redactor))?.bodyTruncated).toBe(true);
    // The slice is a copy: it does not alias (or pin) the up-to-1 MB request buffer.
    source.fill('y');
    expect(raw.body.toString()).toBe('x'.repeat(EXCERPT_MAX_BYTES));
  });

  it('redacts at batch flush, not in recordOutcome, and stores the excerpt on the traffic event', async () => {
    const dbClient = createDatabaseClient(':memory:');
    await dbClient.db.insert(organizations).values({ id: 'org1', name: 'Org', createdAt: 'now', updatedAt: 'now' });
    let redactCalls = 0;
    const counting: SecretRedactor = {
      redact: (text) => {
        redactCalls += 1;
        return redactor.redact(text);
      },
      redactObject: (value) => value,
    };
    let seq = 0;
    const control = createGatewayControl({
      dbClient,
      clock: { now: () => new Date('2026-11-25T10:00:00.000Z') },
      tokenGenerator: { generateId: (prefix) => `${prefix}-${(seq += 1)}`, generateToken: () => 't', hashToken: (t) => t },
      redactor: counting,
    });
    control.setUpstreams('org1', 'tgt', { stable: new URL('http://127.0.0.1:9') });
    const outcome: RequestOutcome = {
      orgId: 'org1',
      targetId: 'tgt',
      method: 'POST',
      path: '/login',
      variant: 'stable',
      status: 401,
      latencyMs: 3,
      blockedByRuleId: null,
      demoActor: null,
      probe: false,
      request: {
        query: '',
        contentType: 'application/json',
        authorization: `Bearer ${SENSITIVE.bearer}`,
        clientIp: '10.0.0.7',
        body: Buffer.from(JSON.stringify({ email: SENSITIVE.email, password: SENSITIVE.password })),
      },
    };
    for (let i = 0; i < 5; i += 1) control.recordOutcome(outcome);
    expect(redactCalls).toBe(0);

    await control.stop();
    expect(redactCalls).toBeGreaterThan(0);
    const rows = await dbClient.db.select().from(trafficEvents);
    expect(rows).toHaveLength(5);
    for (const row of rows) {
      expect(row.requestExcerpt).not.toBeNull();
      for (const value of Object.values(SENSITIVE)) expect(row.requestExcerpt ?? '', value).not.toContain(value);
    }
    // Same principal -> same pseudonym across requests.
    expect(new Set(rows.map((row) => parseRequestExcerpt(row.requestExcerpt)?.principal)).size).toBe(1);
  });
});

describe('I-6 (hunt) — replaying a rule over stored excerpts agrees with the live gateway matcher', () => {
  const redactor = createSecretRedactor();
  const rule: GatewayRule = {
    id: 'r-proto',
    kind: 'block_signature',
    method: 'PATCH',
    path: '/me/preferences',
    matchers: [
      { location: 'body', pattern: '__proto__' },
      { location: 'query', pattern: 'debug=1' },
      { location: 'header', pattern: 'x-evil' },
    ],
    description: 'Block prototype pollution on preferences',
  };
  const requests = [
    { method: 'PATCH', path: '/me/preferences', query: '', body: '{"__proto__":{"isPremium":true}}', at: '2026-11-20T10:00:00.000Z' },
    { method: 'PATCH', path: '/me/preferences', query: 'debug=1', body: '{"theme":"dark"}', at: '2026-11-22T10:00:00.000Z' },
    { method: 'PATCH', path: '/me/preferences', query: '', body: '{"theme":"dark"}', at: '2026-11-21T10:00:00.000Z' },
    { method: 'GET', path: '/me/preferences', query: '', body: '{"__proto__":1}', at: '2026-11-19T10:00:00.000Z' },
    { method: 'PATCH', path: '/transfers', query: '', body: '{"__proto__":1}', at: '2026-11-18T10:00:00.000Z' },
  ];
  const events = requests.map((r) => ({
    method: r.method,
    path: r.path,
    occurredAt: r.at,
    requestExcerpt: buildRequestExcerpt(slice(r.body, r.query), redactor),
  }));

  it('a stored event is a hit iff matchRules matches the same live request', () => {
    const compiled = compileRules([rule]);
    const expected = requests.filter((r) =>
      matchRules(compiled, { method: r.method, path: r.path, query: r.query, headers: {}, body: Buffer.from(r.body) }) !== null).length;
    const result = huntStoredEvents(rule, events);
    expect(expected).toBe(2);
    expect(result.matchCount).toBe(expected);
    expect(result.status).toBe('hits_found');
    expect(result.firstSeenAt).toBe('2026-11-20T10:00:00.000Z');
    expect(result.lastSeenAt).toBe('2026-11-22T10:00:00.000Z');
    expect(result.scannedCount).toBe(5);
  });

  it('flags hits before disclosure only when one predates the advisory', () => {
    expect(huntStoredEvents(rule, events, '2026-11-21T00:00:00.000Z').seenBeforeDisclosure).toBe(true);
    expect(huntStoredEvents(rule, events, '2026-11-01T00:00:00.000Z').seenBeforeDisclosure).toBe(false);
    expect(huntStoredEvents(rule, events, null).seenBeforeDisclosure).toBe(false);
  });

  it('never guesses on rows without an excerpt, and header-only rules report clean', () => {
    const result = huntStoredEvents(rule, [{ method: 'PATCH', path: '/me/preferences', occurredAt: '2026-11-20T00:00:00.000Z', requestExcerpt: null }]);
    expect(result).toMatchObject({ status: 'clean', matchCount: 0, unscannableCount: 1, firstSeenAt: null });
    const headerOnly: GatewayRule = { ...rule, matchers: [{ location: 'header', pattern: '.' }] };
    expect(huntStoredEvents(headerOnly, events).status).toBe('clean');
  });
});
