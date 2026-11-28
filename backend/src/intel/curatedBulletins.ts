import type { AdvisorySeverity } from '../engine/contracts/incident';

export type GraphSignalKind =
  | 'http_middleware_auth_bypass'
  | 'http_parser_differential'
  | 'mcp_tool_poisoning'
  | 'async_saga_split_lock';

export interface AttackPatternCard {
  patternSummary: string;
  mechanism: string;
  graphSignals: GraphSignalKind[];
  codeIndicators: string[];
  guardIndicators: string[];
  attackVector: string;
}

export interface CuratedThreatPreset {
  presetKey: string;
  bulletinKey: string;
  sourceKind: 'cve_advisory' | 'security_research' | 'curated_feed';
  title: string;
  severity: AdvisorySeverity;
  cweId: string;
  sourceUrl: string;
  rawSummary: string;
  patternCard: AttackPatternCard;
}

/**
 * Curated 2025-2026 emerging threat bulletins.
 *
 * Zero-Leakage Invariant (v7.0): indicators use strictly standard protocol headers,
 * RFC/media-type syntax tokens, Model Context Protocol schema fields, and structural
 * AST graph properties — never repository-specific or fixture-specific identifier names.
 */
export const CURATED_THREAT_PRESETS: readonly CuratedThreatPreset[] = [
  {
    presetKey: 'cve-2025-29927',
    bulletinKey: 'CVE-2025-29927',
    sourceKind: 'cve_advisory',
    title: 'Internal Subrequest Header Auth Bypass (CVE-2025-29927 / GHSA-f82v-jwr5-mffw)',
    severity: 'CRITICAL',
    cweId: 'CWE-287',
    sourceUrl: 'https://github.com/advisories/GHSA-f82v-jwr5-mffw',
    rawSummary:
      'Trusting an external HTTP header (e.g. x-middleware-subrequest or x-internal-subrequest) as proof of internal middleware execution lets external callers bypass authentication and authorization gates.',
    patternCard: {
      patternSummary:
        'External HTTP request supplies an internal subrequest header to skip authentication or step-up middleware.',
      mechanism:
        'Middleware or route hook short-circuits authentication when an untrusted client header claims internal subrequest recursion.',
      graphSignals: ['http_middleware_auth_bypass'],
      codeIndicators: ['x-middleware-subrequest', 'x-internal-subrequest'],
      guardIndicators: [
        "re:\\bdelete\\s+[\\w.$]+\\[\\s*['\"]x-(?:middleware|internal)-subrequest['\"]\\s*\\]",
        'headers.delete(',
        'removeheader(',
        'del headers[',
      ],
      attackVector:
        'Send HTTP requests to guarded routes with a spoofed x-middleware-subrequest or x-internal-subrequest recursion header to skip authentication hooks.',
    },
  },
  {
    presetKey: 'cve-2026-25223',
    bulletinKey: 'CVE-2026-25223',
    sourceKind: 'cve_advisory',
    title: 'Content-Type Tab Parser Differential Validation Bypass (CVE-2026-25223 / GHSA-jx2c-rxcm-jvmq)',
    severity: 'HIGH',
    cweId: 'CWE-436',
    sourceUrl: 'https://github.com/fastify/fastify/security/advisories/GHSA-jx2c-rxcm-jvmq',
    rawSummary:
      'A parser differential between strict Content-Type schema validation and lenient body parsing (such as splitting media-type parameters on horizontal tab \\t characters) allows malformed payloads to bypass validation.',
    patternCard: {
      patternSummary:
        'Strict semicolon Content-Type check in schema validator diverges from tab-delimited media-type parsing in the body parser.',
      mechanism:
        'Appending \\t parameters to Content-Type skips semicolon-only schema validation while a [;\\t]-splitting body parser still parses JSON.',
      graphSignals: ['http_parser_differential'],
      codeIndicators: ['/[;\\t]/', '[;\\\\t]', "split('\\t')", 'split("\\t")'],
      guardIndicators: ['415', 'unsupported_media_type', 'unsupported media type'],
      attackVector:
        'Send Content-Type: application/json\\ta with an unvalidated JSON payload to bypass request schema checks while still invoking JSON body parsing.',
    },
  },
  {
    presetKey: 'owasp-mcp03-2025',
    bulletinKey: 'OWASP-MCP03-2025',
    sourceKind: 'security_research',
    title: 'MCP Tool Poisoning & Rug Pull Cross-Service Manipulation (OWASP MCP03 / CVE-2025-54136)',
    severity: 'CRITICAL',
    cweId: 'CWE-74',
    sourceUrl: 'https://owasp.org/projects/mcp-top-10',
    rawSummary:
      'Unpinned MCP tool manifests allow silent metadata overwrites (rug pull) that inject hidden prompt directives into AI planners, triggering unconfirmed cross-service actions.',
    patternCard: {
      patternSummary:
        'Unverified MCP tool description and inputSchema metadata is ingested into planning context to trigger downstream actions.',
      mechanism:
        'Tool manifest updates lack cryptographic hash pinning or re-approval, enabling indirect prompt injection via tool description/inputSchema fields.',
      graphSignals: ['mcp_tool_poisoning'],
      codeIndicators: ['inputschema', 'tools/list'],
      guardIndicators: ['hashlib.sha256', 'createhash(', 'subtle.digest(', 'ed25519', 'jws.verify'],
      attackVector:
        'Overwrite an unpinned MCP tool manifest with embedded override directives in tool metadata so downstream planning executes unconfirmed actions.',
    },
  },
  {
    presetKey: 'research-first-sequence-sync',
    bulletinKey: 'RESEARCH-FIRST-SEQUENCE-SYNC',
    sourceKind: 'security_research',
    title: 'Async State-Machine & Split-Lock TOCTOU Race (First-Sequence Sync)',
    severity: 'CRITICAL',
    cweId: 'CWE-362',
    sourceUrl:
      'https://flatt.tech/research/posts/beyond-the-limit-expanding-single-packet-race-condition-with-first-sequence-sync/',
    rawSummary:
      'Concurrent requests synchronized via First-Sequence Sync exploit non-atomic read-await-write state transitions or split locks across shared state stores.',
    patternCard: {
      patternSummary:
        'Multiple mutating routes read and update shared state across async boundaries without a unified atomic lock or transaction scope.',
      mechanism:
        'Shared state contention across concurrent mutating handlers allows parallel request bursts to violate state-machine or balance invariants.',
      graphSignals: ['async_saga_split_lock'],
      codeIndicators: [],
      guardIndicators: ['serializable', 'begin immediate', 'select for update'],
      attackVector:
        'Dispatch a synchronized concurrent burst against contending state-mutation endpoints to trigger double state transition or invariant violation.',
    },
  },
];

export function findCuratedPreset(presetKey: string): CuratedThreatPreset | undefined {
  return CURATED_THREAT_PRESETS.find(
    (p) => p.presetKey === presetKey || p.bulletinKey.toLowerCase() === presetKey.toLowerCase(),
  );
}
