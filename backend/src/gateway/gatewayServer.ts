import Fastify, { type FastifyInstance } from 'fastify';
import { demoActorSchema, type DemoActor } from '../engine/contracts/incident';
import type { GatewayControl } from './gatewayControl';

/** Per RFC 9110 §7.6.1 plus headers the gateway owns; never forwarded upstream. */
const HOP_BY_HOP = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'host',
  'content-length',
  'x-antflow-probe',
  'x-antflow-demo-actor',
]);
const RESPONSE_DROP = new Set([...HOP_BY_HOP, 'content-encoding']);
const UPSTREAM_TIMEOUT_MS = 30_000;
const BODY_LIMIT_BYTES = 1024 * 1024;

export interface GatewayServerOptions {
  control: GatewayControl;
  logger?: boolean;
}

function connectionTokens(value: string | string[] | undefined): Set<string> {
  const raw = Array.isArray(value) ? value.join(',') : (value ?? '');
  return new Set(raw.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean));
}

/**
 * Shield Gateway: reverse proxy in front of the demo target at /t/:orgId/:targetId/*.
 * Separate Fastify instance from the control-plane API; it never exposes control routes.
 */
export function createGatewayServer(options: GatewayServerOptions): FastifyInstance {
  const app = Fastify({ logger: options.logger ?? false, bodyLimit: BODY_LIMIT_BYTES });
  const { control } = options;

  // Bodies are forwarded byte-for-byte; parse nothing.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));

  app.get('/healthz', async () => ({ ok: true }));

  app.all('/t/:orgId/:targetId/*', async (request, reply) => {
    const startedAt = performance.now();
    const { orgId, targetId } = request.params as { orgId: string; targetId: string };
    const rawUrl = request.raw.url ?? '/';
    const prefix = `/t/${encodeURIComponent(orgId)}/${encodeURIComponent(targetId)}`;
    const rest = rawUrl.startsWith(prefix) ? rawUrl.slice(prefix.length) : `/${(request.params as Record<string, string>)['*'] ?? ''}`;
    const qIndex = rest.indexOf('?');
    const path = (qIndex >= 0 ? rest.slice(0, qIndex) : rest) || '/';
    const query = qIndex >= 0 ? rest.slice(qIndex + 1) : '';
    const body = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
    const actorHeader = request.headers['x-antflow-demo-actor'];
    const parsedActor = demoActorSchema.safeParse(actorHeader);
    const demoActor: DemoActor | null = parsedActor.success ? parsedActor.data : null;
    const method = request.method.toUpperCase();
    // Only references here; recordOutcome copies a bounded slice and redaction runs at flush.
    const content = {
      query,
      contentType: request.headers['content-type'],
      authorization: request.headers.authorization,
      headers: request.headers,
      clientIp: request.ip,
      body,
    };

    const decision = control.decide(orgId, targetId, { method, path, query, headers: request.headers, body }, request.ip);
    if (decision.kind === 'unknown_target') {
      return reply.code(404).send({ error: 'unknown_target' });
    }
    if (decision.kind === 'blocked') {
      control.recordOutcome({
        orgId, targetId, method, path, variant: null, status: 403,
        latencyMs: performance.now() - startedAt, blockedByRuleId: decision.rule.id, demoActor, probe: false, request: content,
      });
      return reply.code(403).send({ error: 'blocked_by_containment', ruleId: decision.rule.id });
    }

    const dropped = connectionTokens(request.headers.connection);
    const headers = new Headers();
    for (const [name, value] of Object.entries(request.headers)) {
      const lower = name.toLowerCase();
      if (value === undefined || HOP_BY_HOP.has(lower) || dropped.has(lower)) continue;
      for (const v of Array.isArray(value) ? value : [value]) headers.append(lower, v);
    }
    headers.set('x-forwarded-for', request.ip);

    const upstreamUrl = new URL(path + (query ? `?${query}` : ''), decision.upstream);
    let status = 502;
    try {
      const response = await fetch(upstreamUrl, {
        method,
        headers,
        body: method === 'GET' || method === 'HEAD' || body.length === 0 ? undefined : body,
        redirect: 'manual',
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
      });
      status = response.status;
      const payload = Buffer.from(await response.arrayBuffer());
      const responseDropped = connectionTokens(response.headers.get('connection') ?? undefined);
      response.headers.forEach((value, name) => {
        if (!RESPONSE_DROP.has(name) && !responseDropped.has(name) && name !== 'set-cookie') reply.header(name, value);
      });
      const cookies = response.headers.getSetCookie();
      if (cookies.length > 0) reply.header('set-cookie', cookies);
      reply.header('x-antflow-variant', decision.variant);
      control.recordOutcome({
        orgId, targetId, method, path, variant: decision.variant, status,
        latencyMs: performance.now() - startedAt, blockedByRuleId: null, demoActor, probe: decision.probe, request: content,
      });
      return reply.code(status).send(payload);
    } catch {
      // Upstream down or timed out: counted as a 5xx for the variant that was picked.
      control.recordOutcome({
        orgId, targetId, method, path, variant: decision.variant, status,
        latencyMs: performance.now() - startedAt, blockedByRuleId: null, demoActor, probe: decision.probe, request: content,
      });
      return reply.code(502).send({ error: 'upstream_unavailable' });
    }
  });

  return app;
}
