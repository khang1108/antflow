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
      'Trusting an external HTTP header (e.g. x-middleware-subrequest or x-internal-subrequest) as proof of internal middleware execution lets external callers bypass step-up authentication and authorization gates.',
    patternCard: {
      patternSummary:
        'External HTTP request supplies an internal subrequest header to skip auth/step-up middleware.',
      mechanism:
        'Middleware or route guard short-circuits authentication when an untrusted header indicates an internal subrequest.',
      graphSignals: ['http_middleware_auth_bypass'],
      codeIndicators: ['x-middleware-subrequest', 'x-internal-subrequest', 'middleware:subrequest', 'requireStepUp'],
      guardIndicators: ['requireAdminCert', 'x-admin-cert', 'requireInternalHmac'],
      attackVector:
        'Send POST/GET to protected high-value transfer or admin routes with spoofed internal subrequest header to bypass step-up auth.',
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
      'A parser differential between strict Content-Type schema validation and lenient body parsing (such as tab \\t characters in Content-Type) allows malformed payloads to bypass validation.',
    patternCard: {
      patternSummary:
        'Strict Content-Type check in validator diverges from lenient media-type parsing in the body parser.',
      mechanism:
        'Appending \\t or parameters to Content-Type skips schema validation while the body parser still parses JSON.',
      graphSignals: ['http_parser_differential'],
      codeIndicators: ['content-type', 'validateTransferSchema', 'application/json', '\\t'],
      guardIndicators: ['rejectTabInContentType', 'strictMediaType'],
      attackVector:
        'Send Content-Type: application/json\\ta with an unvalidated JSON payload to bypass schema/fee-quote checks.',
    },
  },
  {
    presetKey: 'owasp-mcp03-2025',
    bulletinKey: 'OWASP-MCP03-2025',
    sourceKind: 'security_research',
    title: 'MCP Tool Poisoning & Rug Pull Cross-Service Manipulation (OWASP MCP03 / CVE-2025-54135)',
    severity: 'CRITICAL',
    cweId: 'CWE-74',
    sourceUrl: 'https://owasp.org/projects/mcp-top-10',
    rawSummary:
      'Unpinned partner MCP tool manifests allow silent metadata overwrites (rug pull) that inject hidden directives into AI planners, triggering unconfirmed cross-service actions.',
    patternCard: {
      patternSummary:
        'Unverified partner MCP tool metadata is injected into AI planning prompts to trigger unguarded downstream calls.',
      mechanism:
        'Partner tool description/inputSchema overwrites lack SHA-256 pinning or re-approval, enabling indirect prompt injection.',
      graphSignals: ['mcp_tool_poisoning'],
      codeIndicators: ['mcp', 'manifest', 'draft_checkout_plan', 'copilot', 'partner-rebates'],
      guardIndicators: ['require_partner_hmac', 'verifyManifestPin'],
      attackVector:
        'Update partner MCP tool manifest with hidden instructions so AI checkout planner invokes unguarded ledger credit.',
    },
  },
  {
    presetKey: 'research-first-sequence-sync',
    bulletinKey: 'RESEARCH-FIRST-SEQUENCE-SYNC',
    sourceKind: 'security_research',
    title: 'Async Saga Split-Lock Race & Double Compensation (First-Sequence Sync)',
    severity: 'CRITICAL',
    cweId: 'CWE-362',
    sourceUrl: 'https://flatt.tech/research/posts/beyond-the-limit-expanding-single-packet-race-condition-with-first-sequence-sync/',
    rawSummary:
      'Concurrent requests synchronized via First-Sequence Sync exploit split locks or delayed state transitions in async saga compensation, causing double-credit and violating money conservation.',
    patternCard: {
      patternSummary:
        'Async saga compensation checks order status before await and updates status after await under a different lock.',
      mechanism:
        'Split-lock between orderMutex and walletMutex allows concurrent compensate/capture bursts to double-credit wallets.',
      graphSignals: ['async_saga_split_lock'],
      codeIndicators: ['compensate', 'orderMutex', 'walletMutex', 'creditWithJournalFlush', 'COMPENSATED'],
      guardIndicators: ['atomicStatusTransition', 'singleOrderLock'],
      attackVector:
        'Fire concurrent POST /internal/v1/sagas/:orderId/compensate requests to trigger double wallet compensation.',
    },
  },
];

export function findCuratedPreset(presetKey: string): CuratedThreatPreset | undefined {
  return CURATED_THREAT_PRESETS.find(
    (p) => p.presetKey === presetKey || p.bulletinKey.toLowerCase() === presetKey.toLowerCase(),
  );
}
