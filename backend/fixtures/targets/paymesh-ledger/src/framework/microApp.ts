import http, { type IncomingMessage, type ServerResponse } from 'node:http';

export interface MicroRequest {
  method: string;
  url: string;
  path: string;
  query: Record<string, string>;
  params: Record<string, string>;
  headers: Record<string, string | string[] | undefined>;
  body: unknown;
  rawBody: string;
}

export interface MicroReply {
  statusCode: number;
  sent: boolean;
  code(status: number): MicroReply;
  status(status: number): MicroReply;
  header(name: string, value: string): MicroReply;
  send(payload?: unknown): void;
}

export type HookName = 'preHandler' | 'onRequest';
export type PreHandlerHook = (
  req: MicroRequest,
  reply: MicroReply,
) => unknown | Promise<unknown>;
export type RouteHandler = (
  req: MicroRequest,
  reply: MicroReply,
) => unknown | Promise<unknown>;

export interface RouteOptions {
  preHandler?: PreHandlerHook | PreHandlerHook[];
  onRequest?: PreHandlerHook | PreHandlerHook[];
}

export interface RegisterOptions {
  prefix?: string;
}

export interface ListenOptions {
  port: number;
  host?: string;
}

export interface MicroApp {
  get(path: string, handler: RouteHandler): MicroApp;
  get(path: string, optsOrMw: RouteOptions | PreHandlerHook, handler: RouteHandler): MicroApp;
  post(path: string, handler: RouteHandler): MicroApp;
  post(path: string, optsOrMw: RouteOptions | PreHandlerHook, handler: RouteHandler): MicroApp;
  patch(path: string, handler: RouteHandler): MicroApp;
  patch(path: string, optsOrMw: RouteOptions | PreHandlerHook, handler: RouteHandler): MicroApp;
  put(path: string, handler: RouteHandler): MicroApp;
  put(path: string, optsOrMw: RouteOptions | PreHandlerHook, handler: RouteHandler): MicroApp;
  delete(path: string, handler: RouteHandler): MicroApp;
  delete(path: string, optsOrMw: RouteOptions | PreHandlerHook, handler: RouteHandler): MicroApp;
  addHook(name: HookName, fn: PreHandlerHook): MicroApp;
  register(
    plugin: (subApp: MicroApp) => Promise<void> | void,
    opts?: RegisterOptions,
  ): MicroApp;
  ready(): Promise<void>;
  listen(opts: ListenOptions): Promise<string>;
  close(): Promise<void>;
}

interface CompiledRoute {
  method: string;
  pattern: string;
  segments: string[];
  onRequestHooks: PreHandlerHook[];
  preHandlerHooks: PreHandlerHook[];
  handler: RouteHandler;
}

const MAX_BODY_BYTES = 1_048_576;

function normalizePath(prefix: string, routePath: string): string {
  const cleanPrefix = prefix === '/' ? '' : prefix.replace(/\/+$/, '');
  const cleanRoute = routePath.startsWith('/') ? routePath : `/${routePath}`;
  const combined = `${cleanPrefix}${cleanRoute}`.replace(/\/+/g, '/');
  if (combined.length > 1 && combined.endsWith('/')) {
    return combined.slice(0, -1);
  }
  return combined || '/';
}

function splitSegments(pathStr: string): string[] {
  const trimmed = pathStr.replace(/^\/+|\/+$/g, '');
  return trimmed === '' ? [] : trimmed.split('/');
}

function matchRoute(
  routeSegments: string[],
  reqSegments: string[],
): Record<string, string> | null {
  if (routeSegments.length !== reqSegments.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < routeSegments.length; i += 1) {
    const expected = routeSegments[i]!;
    const actual = reqSegments[i]!;
    if (expected.startsWith(':')) {
      params[expected.slice(1)] = decodeURIComponent(actual);
    } else if (expected !== actual) {
      return null;
    }
  }
  return params;
}

function normalizeHookArray(
  hooks: PreHandlerHook | PreHandlerHook[] | undefined,
): PreHandlerHook[] {
  if (!hooks) return [];
  return Array.isArray(hooks) ? [...hooks] : [hooks];
}

async function readRequestBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : (chunk as Buffer);
    totalBytes += buf.length;
    if (totalBytes > MAX_BODY_BYTES) {
      throw new Error('PAYLOAD_TOO_LARGE');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function createReply(res: ServerResponse): MicroReply {
  let statusCode = 200;
  let sent = false;
  const customHeaders: Record<string, string> = {};

  const reply: MicroReply = {
    get statusCode() {
      return statusCode;
    },
    set statusCode(code: number) {
      statusCode = code;
    },
    get sent() {
      return sent;
    },
    code(status: number) {
      statusCode = status;
      return reply;
    },
    status(status: number) {
      statusCode = status;
      return reply;
    },
    header(name: string, value: string) {
      customHeaders[name] = value;
      return reply;
    },
    send(payload?: unknown) {
      if (sent) return;
      sent = true;

      for (const [k, v] of Object.entries(customHeaders)) {
        res.setHeader(k, v);
      }

      if (payload === undefined) {
        res.statusCode = statusCode;
        res.end();
        return;
      }

      if (typeof payload === 'string' || Buffer.isBuffer(payload)) {
        if (!res.hasHeader('content-type')) {
          res.setHeader('content-type', 'text/plain');
        }
        res.statusCode = statusCode;
        res.end(payload);
        return;
      }

      if (!res.hasHeader('content-type')) {
        res.setHeader('content-type', 'application/json');
      }
      res.statusCode = statusCode;
      res.end(JSON.stringify(payload));
    },
  };

  return reply;
}

class MicroAppScope implements MicroApp {
  private readonly routes: CompiledRoute[];
  private readonly pendingPlugins: Promise<void>[];
  private readonly prefix: string;
  private readonly onRequestHooks: PreHandlerHook[];
  private readonly preHandlerHooks: PreHandlerHook[];
  private server: http.Server | null = null;

  constructor(
    routes: CompiledRoute[],
    pendingPlugins: Promise<void>[],
    prefix: string,
    onRequestHooks: PreHandlerHook[],
    preHandlerHooks: PreHandlerHook[],
  ) {
    this.routes = routes;
    this.pendingPlugins = pendingPlugins;
    this.prefix = prefix;
    this.onRequestHooks = [...onRequestHooks];
    this.preHandlerHooks = [...preHandlerHooks];
  }

  private addRoute(
    method: string,
    path: string,
    optsOrMw: RouteOptions | PreHandlerHook | RouteHandler,
    maybeHandler?: RouteHandler,
  ): MicroApp {
    let routeOpts: RouteOptions = {};
    let handler: RouteHandler;

    if (typeof maybeHandler === 'function') {
      handler = maybeHandler;
      if (typeof optsOrMw === 'function') {
        routeOpts = { preHandler: [optsOrMw as PreHandlerHook] };
      } else {
        routeOpts = optsOrMw;
      }
    } else if (typeof optsOrMw === 'function') {
      handler = optsOrMw as RouteHandler;
    } else {
      throw new TypeError(`Route ${method} ${path} requires a handler function`);
    }

    const fullPattern = normalizePath(this.prefix, path);
    this.routes.push({
      method: method.toUpperCase(),
      pattern: fullPattern,
      segments: splitSegments(fullPattern),
      onRequestHooks: [...this.onRequestHooks, ...normalizeHookArray(routeOpts.onRequest)],
      preHandlerHooks: [...this.preHandlerHooks, ...normalizeHookArray(routeOpts.preHandler)],
      handler,
    });
    return this;
  }

  get(
    path: string,
    optsOrMw: RouteOptions | PreHandlerHook | RouteHandler,
    handler?: RouteHandler,
  ): MicroApp {
    return this.addRoute('GET', path, optsOrMw, handler);
  }

  post(
    path: string,
    optsOrMw: RouteOptions | PreHandlerHook | RouteHandler,
    handler?: RouteHandler,
  ): MicroApp {
    return this.addRoute('POST', path, optsOrMw, handler);
  }

  patch(
    path: string,
    optsOrMw: RouteOptions | PreHandlerHook | RouteHandler,
    handler?: RouteHandler,
  ): MicroApp {
    return this.addRoute('PATCH', path, optsOrMw, handler);
  }

  put(
    path: string,
    optsOrMw: RouteOptions | PreHandlerHook | RouteHandler,
    handler?: RouteHandler,
  ): MicroApp {
    return this.addRoute('PUT', path, optsOrMw, handler);
  }

  delete(
    path: string,
    optsOrMw: RouteOptions | PreHandlerHook | RouteHandler,
    handler?: RouteHandler,
  ): MicroApp {
    return this.addRoute('DELETE', path, optsOrMw, handler);
  }

  addHook(name: HookName, fn: PreHandlerHook): MicroApp {
    if (name === 'onRequest') {
      this.onRequestHooks.push(fn);
    } else {
      this.preHandlerHooks.push(fn);
    }
    return this;
  }

  register(
    plugin: (subApp: MicroApp) => Promise<void> | void,
    opts?: RegisterOptions,
  ): MicroApp {
    const childPrefix = normalizePath(this.prefix, opts?.prefix ?? '');
    const childApp = new MicroAppScope(
      this.routes,
      this.pendingPlugins,
      childPrefix,
      this.onRequestHooks,
      this.preHandlerHooks,
    );
    const task = Promise.resolve().then(() => plugin(childApp));
    this.pendingPlugins.push(task);
    return this;
  }

  async ready(): Promise<void> {
    while (this.pendingPlugins.length > 0) {
      const batch = this.pendingPlugins.splice(0, this.pendingPlugins.length);
      await Promise.all(batch);
    }
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const reply = createReply(res);
    try {
      const method = (req.method ?? 'GET').toUpperCase();
      const rawUrl = req.url ?? '/';

      let parsedUrl: URL;
      try {
        parsedUrl = new URL(rawUrl, 'http://127.0.0.1');
      } catch {
        reply.code(400).send({ error: 'Malformed request URL' });
        return;
      }

      const reqPath =
        parsedUrl.pathname.length > 1 && parsedUrl.pathname.endsWith('/')
          ? parsedUrl.pathname.slice(0, -1)
          : parsedUrl.pathname || '/';
      const reqSegments = splitSegments(reqPath);

      let matchedRoute: CompiledRoute | null = null;
      let params: Record<string, string> = {};

      try {
        for (const route of this.routes) {
          if (route.method !== method) continue;
          const m = matchRoute(route.segments, reqSegments);
          if (m !== null) {
            matchedRoute = route;
            params = m;
            break;
          }
        }
      } catch (err) {
        if (err instanceof URIError) {
          reply.code(400).send({ error: 'Malformed URL path parameter' });
          return;
        }
        throw err;
      }

      if (!matchedRoute) {
        reply.code(404).send({ error: 'Not Found', method, path: reqPath });
        return;
      }

      const query: Record<string, string> = {};
      for (const [k, v] of parsedUrl.searchParams.entries()) {
        query[k] = v;
      }

      let rawBody = '';
      let body: unknown = undefined;
      if (method !== 'GET' && method !== 'HEAD') {
        try {
          rawBody = await readRequestBody(req);
        } catch (err) {
          if (err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE') {
            reply.code(413).send({ error: 'Payload too large' });
            return;
          }
          throw err;
        }

        if (rawBody.trim().length > 0) {
          const rawHeader = String(req.headers['content-type'] ?? '').toLowerCase();
          const mediaType = rawHeader.split(';')[0]?.trim() ?? '';
          if (!mediaType || mediaType.endsWith('/json') || mediaType.endsWith('+json')) {
            try {
              body = JSON.parse(rawBody);
            } catch {
              reply.code(400).send({ error: 'Invalid JSON body' });
              return;
            }
          } else {
            body = rawBody;
          }
        }
      }

      const microReq: MicroRequest = {
        method,
        url: rawUrl,
        path: reqPath,
        query,
        params,
        headers: req.headers,
        body,
        rawBody,
      };

      for (const hook of matchedRoute.onRequestHooks) {
        await hook(microReq, reply);
        if (reply.sent) return;
      }
      for (const hook of matchedRoute.preHandlerHooks) {
        await hook(microReq, reply);
        if (reply.sent) return;
      }

      const result = await matchedRoute.handler(microReq, reply);
      if (!reply.sent) {
        reply.send(result);
      }
    } catch (err) {
      if (!reply.sent) {
        const message = err instanceof Error ? err.message : 'Internal server error';
        reply.code(500).send({ error: message });
      }
    }
  }

  async listen(opts: ListenOptions): Promise<string> {
    await this.ready();
    const host = opts.host ?? '127.0.0.1';
    const server = http.createServer((req, res) => {
      void this.handleRequest(req, res).catch(() => {
        if (!res.headersSent) {
          res.statusCode = 500;
          res.end(JSON.stringify({ error: 'Internal server error' }));
        }
      });
    });
    this.server = server;

    await new Promise<void>((resolve, reject) => {
      server.once('error', reject);
      server.listen(opts.port, host, () => {
        server.off('error', reject);
        resolve();
      });
    });

    const address = server.address();
    if (address && typeof address === 'object') {
      return `http://${address.address}:${address.port}`;
    }
    return `http://${host}:${opts.port}`;
  }

  async close(): Promise<void> {
    if (!this.server) return;
    const server = this.server;
    this.server = null;
    await new Promise<void>((resolve, reject) => {
      server.close((err) => {
        if (err) reject(err);
        else resolve();
      });
    });
  }
}

export function createMicroApp(): MicroApp {
  return new MicroAppScope([], [], '', [], []);
}
