import { Writable } from 'node:stream';

/**
 * Human-readable stream for pino (Fastify's logger). Each JSON log line becomes one coloured line:
 *   12:04:31.120  INFO  → GET /api/v1/incidents  reqId=req-3
 * Colours are dropped when stdout is not a TTY or NO_COLOR is set, so logs stay clean in files.
 */

const RESET = '\x1b[0m';
const DIM = '\x1b[2m';
const BOLD = '\x1b[1m';
const RED = '\x1b[31m';
const GREEN = '\x1b[32m';
const YELLOW = '\x1b[33m';
const BLUE = '\x1b[34m';
const MAGENTA = '\x1b[35m';
const CYAN = '\x1b[36m';
const GRAY = '\x1b[90m';

interface LevelStyle {
  label: string;
  color: string;
}

const LEVELS: Readonly<Record<number, LevelStyle>> = {
  10: { label: 'TRACE', color: GRAY },
  20: { label: 'DEBUG', color: CYAN },
  30: { label: 'INFO ', color: GREEN },
  40: { label: 'WARN ', color: YELLOW },
  50: { label: 'ERROR', color: `${BOLD}${RED}` },
  60: { label: 'FATAL', color: `${BOLD}${MAGENTA}` },
};

/** Keys pino/Fastify already render or that only add noise on a dev console. */
const HIDDEN_KEYS = new Set(['level', 'time', 'pid', 'hostname', 'msg', 'v', 'reqId', 'req', 'res', 'responseTime', 'err']);

export interface PrettyFormatOptions {
  color: boolean;
}

function paint(text: string, style: string, color: boolean): string {
  return color ? `${style}${text}${RESET}` : text;
}

function statusColor(statusCode: number): string {
  if (statusCode >= 500) return `${BOLD}${RED}`;
  if (statusCode >= 400) return YELLOW;
  if (statusCode >= 300) return CYAN;
  return GREEN;
}

function formatTime(epochMs: number): string {
  const date = new Date(epochMs);
  const pad = (n: number, width = 2) => String(n).padStart(width, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(date.getMilliseconds(), 3)}`;
}

function formatValue(value: unknown): string {
  if (typeof value === 'string') return /\s/.test(value) ? JSON.stringify(value) : value;
  return JSON.stringify(value);
}

/** Formats one parsed pino record. Returns null for records that are not objects. */
export function formatPrettyRecord(
  record: Record<string, unknown>,
  options: PrettyFormatOptions,
  route?: string,
): string {
  const { color } = options;
  const level = typeof record.level === 'number' ? record.level : 30;
  const style = LEVELS[level] ?? LEVELS[30]!;
  const time = typeof record.time === 'number' ? formatTime(record.time) : '';
  const msg = typeof record.msg === 'string' ? record.msg : '';
  const reqId = typeof record.reqId === 'string' ? record.reqId : undefined;
  const req = record.req as { method?: string; url?: string } | undefined;
  const requestLine = req ? `${req.method ?? ''} ${req.url ?? ''}` : route;
  const res = record.res as { statusCode?: number } | undefined;
  const responseTime = typeof record.responseTime === 'number' ? Math.round(record.responseTime) : undefined;

  const parts: string[] = [];
  parts.push(paint(time, DIM, color));
  parts.push(paint(style.label, style.color, color));

  if (msg === 'incoming request' && requestLine) {
    parts.push(paint(`→ ${requestLine}`, BLUE, color));
  } else if (msg === 'request completed' && requestLine) {
    const code = res?.statusCode ?? 0;
    const timing = responseTime !== undefined ? ` ${responseTime}ms` : '';
    parts.push(paint(`← ${code}`, statusColor(code), color));
    parts.push(paint(`${requestLine}${timing}`, DIM, color));
  } else {
    parts.push(paint(msg, level >= 50 ? `${BOLD}${RED}` : '', color));
  }

  if (reqId) parts.push(paint(`reqId=${reqId}`, GRAY, color));

  const extras: string[] = [];
  for (const [key, value] of Object.entries(record)) {
    if (HIDDEN_KEYS.has(key) || value === undefined) continue;
    extras.push(`${key}=${formatValue(value)}`);
  }
  if (extras.length > 0) parts.push(paint(extras.join(' '), GRAY, color));

  let line = parts.filter((p) => p.length > 0).join('  ');

  const err = record.err as { type?: string; message?: string; stack?: string } | undefined;
  if (err && typeof err === 'object') {
    const head = `${err.type ?? 'Error'}: ${err.message ?? ''}`;
    line += `\n    ${paint(head, RED, color)}`;
    if (err.stack) {
      const frames = err.stack.split('\n').slice(1, 6).map((f) => `    ${paint(f.trim(), GRAY, color)}`);
      if (frames.length > 0) line += `\n${frames.join('\n')}`;
    }
  }
  return line;
}

/**
 * Writable that accepts pino's newline-delimited JSON and writes formatted lines to `target`.
 * Lines that are not JSON pass through unchanged, so nothing is lost.
 */
export function createPrettyLogStream(
  target: NodeJS.WritableStream = process.stdout,
  options: Partial<PrettyFormatOptions> = {},
): Writable {
  const color = options.color ?? (Boolean(target instanceof Object && 'isTTY' in target && target.isTTY) && !process.env.NO_COLOR);
  let buffered = '';
  /** reqId -> "METHOD /url" from the incoming line, so the completed line can name the route. */
  const routes = new Map<string, string>();
  const MAX_TRACKED_ROUTES = 500;

  const writeLine = (raw: string) => {
    if (raw.trim().length === 0) return;
    let output: string;
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        output = raw;
      } else {
        const record = parsed as Record<string, unknown>;
        const req = record.req as { method?: string; url?: string } | undefined;
        const reqId = typeof record.reqId === 'string' ? record.reqId : undefined;
        let route: string | undefined;
        if (reqId && req && record.msg === 'incoming request') {
          if (routes.size >= MAX_TRACKED_ROUTES) routes.clear();
          routes.set(reqId, `${req.method ?? ''} ${req.url ?? ''}`);
        } else if (reqId && record.msg === 'request completed') {
          route = routes.get(reqId);
          routes.delete(reqId);
        }
        output = formatPrettyRecord(record, { color }, route);
      }
    } catch {
      output = raw;
    }
    target.write(`${output}\n`);
  };

  return new Writable({
    write(chunk: Buffer | string, _encoding, callback) {
      buffered += chunk.toString();
      let newline = buffered.indexOf('\n');
      while (newline !== -1) {
        writeLine(buffered.slice(0, newline));
        buffered = buffered.slice(newline + 1);
        newline = buffered.indexOf('\n');
      }
      callback();
    },
    final(callback) {
      writeLine(buffered);
      buffered = '';
      callback();
    },
  });
}
