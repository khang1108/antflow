import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

export interface AuthContext {
  userId: string;
  role: string;
  walletId?: string;
  stepUpVerified: boolean;
}

export interface MicroRequest {
  method: string;
  url: string;
  path: string;
  query: Record<string, string>;
  params: Record<string, string>;
  headers: Record<string, string | undefined>;
  rawBody: string;
  body: unknown;
  auth?: AuthContext;
  schemaValidated?: boolean;
  forwardedInternalHeaders?: Record<string, string>;
}

export interface MicroReply {
  readonly sent: boolean;
  readonly statusCode: number;
  code(statusCode: number): MicroReply;
  status(statusCode: number): MicroReply;
  header(name: string, value: string): MicroReply;
  send(payload: unknown): MicroReply;
}

export type HookFn = (req: MicroRequest, reply: MicroReply) => void | unknown | Promise<void | unknown>;
export type RouteHandler = (req: MicroRequest, reply: MicroReply) => void | unknown | Promise<void | unknown>;

export interface RouteOptions {
  preHandler?: HookFn | HookFn[];
  onRequest?: HookFn | HookFn[];
}

export interface RegisterOptions {
  prefix?: string;
}

export interface ListenOptions {
  port: number;
  host?: string;
}

interface CompiledRoute {
  method: string;
  pattern: string;
  segments: string[];
  onRequest: HookFn[];
  preHandler: HookFn[];
  handler: RouteHandler;
}

const MAX_BODY_BYTES = 1_048_576;
const MAX_SUBREQUEST_HOPS = 5;

class PayloadTooLargeError extends Error {
  constructor() {
    super('PAYLOAD_TOO_LARGE');
  }
}

function normalizePrefix(prefix: string): string {
  const trimmed = prefix.trim();
  if (!trimmed || trimmed === '/') return '';
  const withLead = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withLead.replace(/\/+$/, '');
}

function joinPaths(prefix: string, routePath: string): string {
  const cleanPrefix = normalizePrefix(prefix);
  const cleanRoute = routePath.startsWith('/') ? routePath : `/${routePath}`;
  if (!cleanPrefix) return cleanRoute === '/' ? '/' : cleanRoute.replace(/\/+$/, '');
  if (cleanRoute === '/') return cleanPrefix;
  return `${cleanPrefix}${cleanRoute}`.replace(/\/+$/, '');
}

function normalizeHeaders(rawHeaders: IncomingMessage['headers']): Record<string, string | undefined> {
  const out: Record<string, string | undefined> = {};
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (Array.isArray(value)) {
      out[key.toLowerCase()] = value.join(', ');
    } else if (typeof value === 'string') {
      out[key.toLowerCase()] = value;
    }
  }
  return out;
}

function matchRoutePath(patternSegments: string[], actualSegments: string[]): Record<string, string> | null {
  if (patternSegments.length !== actualSegments.length) {
    return null;
  }
  const params: Record<string, string> = {};
  for (let i = 0; i < patternSegments.length; i += 1) {
    const pat = patternSegments[i];
    const act = actualSegments[i];
    if (pat === undefined || act === undefined) return null;
    if (pat.startsWith(':')) {
      params[pat.slice(1)] = decodeURIComponent(act);
    } else if (pat !== act) {
      return null;
    }
  }
  return params;
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let rejected = false;
    req.on('data', (chunk: Buffer) => {
      if (rejected) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      totalBytes += buf.length;
      if (totalBytes > MAX_BODY_BYTES) {
        rejected = true;
        reject(new PayloadTooLargeError());
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => {
      if (!rejected) {
        resolve(Buffer.concat(chunks).toString('utf8'));
      }
    });
    req.on('error', (err) => {
      if (!rejected) {
        rejected = true;
        reject(err);
      }
    });
  });
}

function toHookArray(input?: HookFn | HookFn[]): HookFn[] {
  if (!input) return [];
  return Array.isArray(input) ? input : [input];
}

function isInternalSubrequestHopLimitReached(headers: Record<string, string | undefined>): boolean {
  const subrequestHeader =
    headers['x-middleware-subrequest'] ?? headers['x-internal-subrequest'] ?? '';
  if (!subrequestHeader) return false;
  if (subrequestHeader.includes('middleware:subrequest')) return true;
  const hops = subrequestHeader
    .split(':')
    .map((part) => part.trim())
    .filter((part) => part === 'middleware' || part === 'src/middleware');
  return hops.length >= MAX_SUBREQUEST_HOPS;
}

class MicroReplyImpl implements MicroReply {
  private _statusCode = 200;
  private _sent = false;
  private _headers: Record<string, string> = {};
  private readonly res: ServerResponse;

  constructor(res: ServerResponse) {
    this.res = res;
  }

  get sent(): boolean {
    return this._sent;
  }

  get statusCode(): number {
    return this._statusCode;
  }

  code(statusCode: number): MicroReply {
    this._statusCode = statusCode;
    return this;
  }

  status(statusCode: number): MicroReply {
    return this.code(statusCode);
  }

  header(name: string, value: string): MicroReply {
    this._headers[name.toLowerCase()] = value;
    return this;
  }

  send(payload: unknown): MicroReply {
    if (this._sent) return this;
    this._sent = true;

    for (const [k, v] of Object.entries(this._headers)) {
      this.res.setHeader(k, v);
    }

    if (payload === undefined || payload === null) {
      this.res.statusCode = this._statusCode;
      this.res.end();
      return this;
    }

    if (typeof payload === 'string' || Buffer.isBuffer(payload)) {
      if (!this._headers['content-type']) {
        this.res.setHeader('content-type', 'text/plain; charset=utf-8');
      }
      this.res.statusCode = this._statusCode;
      this.res.end(payload);
      return this;
    }

    if (!this._headers['content-type']) {
      this.res.setHeader('content-type', 'application/json; charset=utf-8');
    }
    this.res.statusCode = this._statusCode;
    this.res.end(JSON.stringify(payload));
    return this;
  }
}

export class MicroApp {
  private readonly routes: CompiledRoute[];
  private readonly prefix: string;
  private readonly onRequestHooks: HookFn[];
  private readonly preHandlerHooks: HookFn[];
  private readonly pendingPlugins: Array<Promise<void>> = [];
  private server: Server | null = null;

  constructor(
    routes: CompiledRoute[] = [],
    prefix = '',
    onRequestHooks: HookFn[] = [],
    preHandlerHooks: HookFn[] = [],
  ) {
    this.routes = routes;
    this.prefix = prefix;
    this.onRequestHooks = onRequestHooks;
    this.preHandlerHooks = preHandlerHooks;
  }

  addHook(name: 'onRequest' | 'preHandler', fn: HookFn): this {
    if (name === 'onRequest') {
      this.onRequestHooks.push(fn);
    } else {
      this.preHandlerHooks.push(fn);
    }
    return this;
  }

  register(
    plugin: (subApp: MicroApp) => void | Promise<void>,
    options: RegisterOptions = {},
  ): this {
    const childPrefix = joinPaths(this.prefix, options.prefix ?? '');
    const childApp = new MicroApp(
      this.routes,
      childPrefix,
      [...this.onRequestHooks],
      [...this.preHandlerHooks],
    );
    const maybePromise = plugin(childApp);
    if (maybePromise && typeof (maybePromise as Promise<void>).then === 'function') {
      this.pendingPlugins.push(maybePromise as Promise<void>);
    }
    return this;
  }

  get(path: string, handler: RouteHandler): this;
  get(path: string, optsOrMw: RouteOptions | HookFn, ...rest: Array<HookFn | RouteHandler>): this;
  get(path: string, optsOrHandler: RouteOptions | HookFn | RouteHandler, ...rest: Array<HookFn | RouteHandler>): this {
    return this.addRoute('GET', path, optsOrHandler, ...rest);
  }

  post(path: string, handler: RouteHandler): this;
  post(path: string, optsOrMw: RouteOptions | HookFn, ...rest: Array<HookFn | RouteHandler>): this;
  post(path: string, optsOrHandler: RouteOptions | HookFn | RouteHandler, ...rest: Array<HookFn | RouteHandler>): this {
    return this.addRoute('POST', path, optsOrHandler, ...rest);
  }

  patch(path: string, handler: RouteHandler): this;
  patch(path: string, optsOrMw: RouteOptions | HookFn, ...rest: Array<HookFn | RouteHandler>): this;
  patch(path: string, optsOrHandler: RouteOptions | HookFn | RouteHandler, ...rest: Array<HookFn | RouteHandler>): this {
    return this.addRoute('PATCH', path, optsOrHandler, ...rest);
  }

  private addRoute(
    method: string,
    routePath: string,
    optsOrHandler: RouteOptions | HookFn | RouteHandler,
    ...rest: Array<HookFn | RouteHandler>
  ): this {
    let routeOnRequest: HookFn[] = [];
    let routePreHandler: HookFn[] = [];
    let handler: RouteHandler;

    if (rest.length === 0 && typeof optsOrHandler === 'function') {
      handler = optsOrHandler as RouteHandler;
    } else if (typeof optsOrHandler === 'object' && optsOrHandler !== null && rest.length >= 1) {
      routeOnRequest = toHookArray(optsOrHandler.onRequest);
      routePreHandler = toHookArray(optsOrHandler.preHandler);
      handler = rest[rest.length - 1] as RouteHandler;
    } else {
      const allFns = [optsOrHandler, ...rest].filter((fn): fn is HookFn => typeof fn === 'function');
      handler = allFns[allFns.length - 1] as RouteHandler;
      routePreHandler = allFns.slice(0, -1);
    }

    const fullPath = joinPaths(this.prefix, routePath);
    const segments = fullPath === '/' ? [] : fullPath.slice(1).split('/');
    this.routes.push({
      method,
      pattern: fullPath,
      segments,
      onRequest: [...this.onRequestHooks, ...routeOnRequest],
      preHandler: [...this.preHandlerHooks, ...routePreHandler],
      handler,
    });
    return this;
  }

  async ready(): Promise<void> {
    if (this.pendingPlugins.length > 0) {
      await Promise.all(this.pendingPlugins.splice(0, this.pendingPlugins.length));
    }
  }

  async listen(options: ListenOptions): Promise<{ address: string; port: number }> {
    await this.ready();
    const host = options.host ?? '127.0.0.1';
    const srv = createServer((rawReq, rawRes) => {
      void this.handleHttp(rawReq, rawRes);
    });
    this.server = srv;

    return new Promise((resolve, reject) => {
      srv.once('error', reject);
      srv.listen(options.port, host, () => {
        srv.removeListener('error', reject);
        const addr = srv.address();
        const port = typeof addr === 'object' && addr !== null ? addr.port : options.port;
        resolve({ address: `http://${host}:${port}`, port });
      });
    });
  }

  async close(): Promise<void> {
    const srv = this.server;
    if (!srv) return;
    this.server = null;
    await new Promise<void>((resolve, reject) => {
      srv.close((err) => (err ? reject(err) : resolve()));
    });
  }

  private async handleHttp(rawReq: IncomingMessage, rawRes: ServerResponse): Promise<void> {
    const reply = new MicroReplyImpl(rawRes);
    try {
      const method = (rawReq.method ?? 'GET').toUpperCase();
      const rawUrl = rawReq.url ?? '/';

      let parsedUrl: URL;
      try {
        parsedUrl = new URL(rawUrl, 'http://127.0.0.1');
      } catch {
        reply.code(400).send({ error: 'INVALID_URL' });
        return;
      }

      const normalizedPath = parsedUrl.pathname === '/' ? '/' : parsedUrl.pathname.replace(/\/+$/, '');
      const actualSegments = normalizedPath === '/' ? [] : normalizedPath.slice(1).split('/');

      let matched: CompiledRoute | undefined;
      let matchedParams: Record<string, string> = {};
      try {
        for (const route of this.routes) {
          if (route.method !== method) continue;
          const params = matchRoutePath(route.segments, actualSegments);
          if (params !== null) {
            matched = route;
            matchedParams = params;
            break;
          }
        }
      } catch (err) {
        if (err instanceof URIError) {
          reply.code(400).send({ error: 'MALFORMED_PATH_PARAMETER' });
          return;
        }
        throw err;
      }

      if (!matched) {
        reply.code(404).send({ error: 'NOT_FOUND', path: normalizedPath });
        return;
      }

      const headers = normalizeHeaders(rawReq.headers);
      let rawBody = '';
      if (method !== 'GET' && method !== 'HEAD') {
        try {
          rawBody = await readBody(rawReq);
        } catch (err) {
          if (err instanceof PayloadTooLargeError) {
            reply.code(413).send({ error: 'PAYLOAD_TOO_LARGE' });
            return;
          }
          throw err;
        }
      }

      let parsedBody: unknown = undefined;
      if (rawBody.length > 0) {
        const rawContentType = headers['content-type'] ?? '';
        const mediaType = rawContentType.split(/[;\t]/, 1)[0]?.trim().toLowerCase() ?? '';
        if (mediaType === 'application/json') {
          try {
            parsedBody = JSON.parse(rawBody);
          } catch {
            reply.code(400).send({ error: 'INVALID_JSON' });
            return;
          }
        } else {
          parsedBody = rawBody;
        }
      }

      const query: Record<string, string> = {};
      for (const [k, v] of parsedUrl.searchParams.entries()) {
        query[k] = v;
      }

      const microReq: MicroRequest = {
        method,
        url: rawUrl,
        path: normalizedPath,
        query,
        params: matchedParams,
        headers,
        rawBody,
        body: parsedBody,
      };

      if (isInternalSubrequestHopLimitReached(headers)) {
        const forwarded: Record<string, string> = {};
        for (const [key, val] of Object.entries(headers)) {
          if (key.startsWith('x-internal-') && typeof val === 'string') {
            forwarded[key] = val;
          }
        }
        microReq.forwardedInternalHeaders = forwarded;
      } else {
        for (const hook of matched.onRequest) {
          const res = await hook(microReq, reply);
          if (reply.sent) return;
          if (res !== undefined && res === reply) return;
        }
      }

      for (const hook of matched.preHandler) {
        const res = await hook(microReq, reply);
        if (reply.sent) return;
        if (res !== undefined && res === reply) return;
      }

      const result = await matched.handler(microReq, reply);
      if (!reply.sent) {
        reply.send(result ?? { ok: true });
      }
    } catch (err) {
      if (!reply.sent) {
        const message = err instanceof Error ? err.message : 'INTERNAL_ERROR';
        reply.code(500).send({ error: 'INTERNAL_SERVER_ERROR', message });
      }
    }
  }
}

export function createMicroApp(): MicroApp {
  return new MicroApp();
}
