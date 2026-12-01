import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AuthSession } from '@contracts/index';
import {
  incidentsApi,
  matchesAdvisoryFilter,
  sortAdvisoriesBySystemImpact,
  type AdvisoryRecordSummary,
} from '@/shared/api/incidentsApi';
import type { SecurityTargetSummary } from '@/shared/api/policiesApi';
import type {
  AuditRunDto,
  RuntimeStatusDto,
  WatchdogConfigDto,
  WatchdogCoverageDto,
  WatchdogPollRunDto,
} from '@/shared/api/securityApi';
import type { AnomalyClusterDto } from '@/shared/api/shieldApi';
import { AdvisoryExplorerPanel } from './AdvisoryExplorerPanel';
import { AdvisoryImportPage } from './AdvisoryImportPage';
import { AuditRunPanel } from './AuditRunPanel';
import { GatewayMonitorPanel } from './GatewayMonitorPanel';
import { WatchdogCoverageStrip } from './WatchdogCoverageStrip';

const NOOP = () => undefined;

const mockWorkforceState = vi.hoisted(() => ({
  authSession: null as AuthSession | null,
  security: { targets: [], skillPacks: [] },
  setSecurityTargets: () => undefined,
  setRoute: () => undefined,
  showToast: () => undefined,
}));

vi.mock('@/store/useWorkforceStore', () => ({
  useWorkforceStore: (selector?: (state: typeof mockWorkforceState) => unknown) =>
    selector ? selector(mockWorkforceState) : mockWorkforceState,
}));

function setAdminRole(isAdmin: boolean) {
  const session: AuthSession = {
    sessionId: 'sess-1',
    organization: {
      id: 'org-1',
      name: 'Test Org',
      slug: 'test-org',
      createdAt: '2026-11-28T00:00:00.000Z',
    },
    principal: {
      id: 'user-1',
      orgId: 'org-1',
      displayName: 'Operator',
      email: 'ops@example.test',
      initials: 'OP',
      roles: isAdmin ? ['org_admin'] : ['viewer'],
      authSource: 'local_session',
    },
  };
  mockWorkforceState.authSession = session;
}

const SAMPLE_TARGETS: SecurityTargetSummary[] = [
  { id: 't-1', targetId: 'finledger-pay', name: 'FinLedger Pay', language: 'node_ts' },
  { id: 't-2', targetId: 'docflow-vault-py', name: 'DocFlow Vault', language: 'python' },
];

const SAMPLE_COVERAGE: WatchdogCoverageDto = {
  targets: [
    {
      targetId: 'finledger-pay',
      displayName: 'FinLedger Pay',
      language: 'node_ts',
      lockfiles: [
        {
          path: 'package-lock.json',
          ecosystem: 'npm',
          readable: true,
          prodPackages: 34,
          devPackages: 19,
        },
      ],
      healthy: true,
    },
    {
      targetId: 'docflow-vault-py',
      displayName: 'DocFlow Vault',
      language: 'python',
      lockfiles: [
        {
          path: 'uv.lock',
          ecosystem: 'pypi',
          readable: false,
          prodPackages: 0,
          devPackages: 0,
          error: 'ENOENT: uv.lock missing',
        },
      ],
      healthy: false,
    },
  ],
  totals: {
    targetsCount: 2,
    healthyTargetsCount: 1,
    prodPackagesCount: 34,
    devPackagesCount: 19,
    queuedAssessmentsCount: 2,
  },
};

const SAMPLE_HISTORY: WatchdogPollRunDto[] = [
  {
    id: 'poll-1',
    trigger: 'manual',
    targetIds: ['finledger-pay'],
    packagesQueried: 34,
    advisoriesFetched: 4,
    actionableFound: 2,
    incidentsOpened: 1,
    queuedCount: 1,
    filteredDevOrUncalled: 2,
    skippedKnown: 1,
    truncated: true,
    completedAt: '2026-11-28T15:00:00.000Z',
  },
];

const SAMPLE_RUNTIME: RuntimeStatusDto = {
  watchdog: { enabled: true, intervalMs: 900_000, inFlight: false, lastTick: null },
  anomaly: { enabled: true, windowSeconds: 120 },
  auditScheduler: { enabled: true, scheduledHour: 2 },
  gateway: { port: 4330, listening: true, servingTargetsCount: 2 },
  sandbox: { enabled: true },
  notifications: { inApp: true, slackConfigured: false },
  demoEnabled: false,
};

const SAMPLE_CONFIG: WatchdogConfigDto = {
  orgId: 'org-1',
  enabled: true,
  paused: false,
  osvEnabled: true,
  threatIntelEnabled: true,
  gitSyncEnabled: true,
  intervalMinutes: 15,
  minSeverity: 'HIGH',
  maxCampaignsPerTick: 4,
  lastTickAt: null,
  nextTickAt: null,
  updatedAt: '2026-11-28T15:00:00.000Z',
  updatedBy: 'user-1',
};

const SAMPLE_ADVISORIES: AdvisoryRecordSummary[] = [
  {
    id: 'adv-crit-dev',
    advisoryId: 'GHSA-crit-dev-only',
    aliases: ['CVE-2026-9999'],
    ecosystem: 'npm',
    packageName: 'vitest-helper',
    severity: 'CRITICAL',
    status: 'not_affected',
    receivedAt: '2026-11-28T14:00:00.000Z',
    summary: 'RCE in test runner helper',
    fixedVersions: ['2.0.1'],
    cvss: 9.8,
    maxSystemImpactLevel: 'NONE',
    maxSystemImpactScore: 7,
    assessments: [
      {
        targetId: 'finledger-pay',
        packageName: 'vitest-helper',
        resolvedVersion: '2.0.0',
        dependencyScope: 'dev_only',
        reachabilityTier: 'dev_only_dep',
        systemImpactLevel: 'NONE',
        systemImpactScore: 7,
        disposition: 'filtered_dev_only',
        incidentId: null,
        matchedEntrypoints: [],
        hasAuthGuard: false,
        structuralSignals: ['dev_only_dependency'],
        rationale: 'Only present in devDependencies; not bundled in production runtime.',
      },
    ],
  },
  {
    id: 'adv-low-unauth',
    advisoryId: 'GHSA-low-unauth-hit',
    aliases: ['CVE-2026-1111'],
    ecosystem: 'npm',
    packageName: 'express-parser',
    severity: 'LOW',
    status: 'incident_opened',
    receivedAt: '2026-11-28T13:00:00.000Z',
    summary: 'Header smuggling in express-parser',
    fixedVersions: ['1.4.2'],
    cvss: 3.1,
    maxSystemImpactLevel: 'CRITICAL',
    maxSystemImpactScore: 89,
    assessments: [
      {
        targetId: 'finledger-pay',
        packageName: 'express-parser',
        resolvedVersion: '1.4.0',
        dependencyScope: 'prod',
        reachabilityTier: 'entrypoint_reachable',
        systemImpactLevel: 'CRITICAL',
        systemImpactScore: 89,
        disposition: 'incident_opened',
        incidentId: 'inc-unauth-1',
        matchedEntrypoints: ['POST /api/transfer'],
        hasAuthGuard: false,
        structuralSignals: ['unauthenticated_entrypoint', 'state_mutation_or_contention'],
        rationale: 'Reached from unauthenticated POST /api/transfer touching stateful handler.',
      },
    ],
  },
  {
    id: 'adv-queued',
    advisoryId: 'GHSA-med-queued',
    ecosystem: 'pypi',
    packageName: 'starlette',
    severity: 'MEDIUM',
    status: 'received',
    receivedAt: '2026-11-28T12:00:00.000Z',
    summary: 'Queued high impact advisory',
    fixedVersions: ['0.40.0'],
    cvss: 5.5,
    maxSystemImpactLevel: 'HIGH',
    maxSystemImpactScore: 72,
    assessments: [
      {
        targetId: 'docflow-vault-py',
        packageName: 'starlette',
        resolvedVersion: '0.38.0',
        dependencyScope: 'prod',
        reachabilityTier: 'entrypoint_reachable',
        systemImpactLevel: 'HIGH',
        systemImpactScore: 72,
        disposition: 'queued_by_impact',
        incidentId: null,
        matchedEntrypoints: ['POST /upload'],
        hasAuthGuard: true,
        structuralSignals: ['guarded_entrypoint'],
        rationale: 'Queued behind higher-impact items by concurrency budget.',
      },
    ],
  },
  {
    id: 'adv-uncalled',
    advisoryId: 'GHSA-high-uncalled',
    ecosystem: 'npm',
    packageName: 'unused-pkg',
    severity: 'HIGH',
    status: 'not_affected',
    receivedAt: '2026-11-28T11:00:00.000Z',
    summary: 'Installed in prod lockfile but never imported',
    fixedVersions: ['3.1.0'],
    cvss: 7.5,
    maxSystemImpactLevel: 'LOW',
    maxSystemImpactScore: 15,
    assessments: [
      {
        targetId: 'finledger-pay',
        packageName: 'unused-pkg',
        resolvedVersion: '3.0.0',
        dependencyScope: 'prod',
        reachabilityTier: 'uncalled_prod_dep',
        systemImpactLevel: 'LOW',
        systemImpactScore: 15,
        disposition: 'filtered_uncalled',
        incidentId: null,
        matchedEntrypoints: [],
        hasAuthGuard: false,
        structuralSignals: [],
        rationale: 'No code graph callsites found for unused-pkg.',
      },
    ],
  },
];

describe('Watchdog / Signal Sources UI Components', () => {
  afterEach(() => {
    mockWorkforceState.authSession = null;
    vi.restoreAllMocks();
  });

  it('renders WatchdogCoverageStrip 3-stream banner, lockfile warnings, scan actions, and poll history', () => {
    const html = renderToStaticMarkup(
      createElement(WatchdogCoverageStrip, {
        coverage: SAMPLE_COVERAGE,
        history: SAMPLE_HISTORY,
        runtimeStatus: SAMPLE_RUNTIME,
        watchdogConfig: SAMPLE_CONFIG,
        scheduledTargetsCount: 1,
        isOrgAdmin: true,
        onScanTarget: NOOP,
        initialHistoryOpen: true,
      }),
    );

    expect(html).toContain('Dual-Radar Watchdog');
    expect(html).toContain('Scheduled Code Audits');
    expect(html).toContain('Runtime Shield');
    expect(html).toContain('1/2 targets healthy');
    expect(html).toContain('34 prod pkg(s)');
    expect(html).toContain('19 dev-only pkg(s)');
    expect(html).toContain('2 queued by impact');
    expect(html).toContain('Lockfile coverage warning');
    expect(html).toContain('ENOENT: uv.lock missing');
    expect(html).toContain('Scan Target');
    expect(html).toContain('Recent OSV Poll Runs');
    expect(html).toContain('truncated');
    expect(html).toContain('2 actionable');
  });

  it('ranks and filters dual-perspective advisories and shows expanded breakdown + Open Incident', () => {
    const sorted = sortAdvisoriesBySystemImpact(SAMPLE_ADVISORIES);
    expect(sorted.map((a) => a.advisoryId)).toEqual([
      'GHSA-low-unauth-hit',
      'GHSA-med-queued',
      'GHSA-high-uncalled',
      'GHSA-crit-dev-only',
    ]);

    expect(
      SAMPLE_ADVISORIES.filter((a) => matchesAdvisoryFilter(a, 'actionable')).map(
        (a) => a.advisoryId,
      ),
    ).toEqual(['GHSA-low-unauth-hit']);
    expect(
      SAMPLE_ADVISORIES.filter((a) => matchesAdvisoryFilter(a, 'queued')).map(
        (a) => a.advisoryId,
      ),
    ).toEqual(['GHSA-med-queued']);
    expect(
      SAMPLE_ADVISORIES.filter((a) => matchesAdvisoryFilter(a, 'uncalled')).map(
        (a) => a.advisoryId,
      ),
    ).toEqual(['GHSA-high-uncalled']);
    expect(
      SAMPLE_ADVISORIES.filter((a) => matchesAdvisoryFilter(a, 'dev_only')).map(
        (a) => a.advisoryId,
      ),
    ).toEqual(['GHSA-crit-dev-only']);

    const html = renderToStaticMarkup(
      createElement(AdvisoryExplorerPanel, {
        advisories: SAMPLE_ADVISORIES,
        targets: SAMPLE_TARGETS,
        onOpenIncident: NOOP,
        initialExpandedAdvisoryId: 'GHSA-low-unauth-hit',
      }),
    );

    const lowUnauthIndex = html.indexOf('GHSA-low-unauth-hit');
    const critDevIndex = html.indexOf('GHSA-crit-dev-only');
    expect(lowUnauthIndex).toBeGreaterThan(-1);
    expect(critDevIndex).toBeGreaterThan(lowUnauthIndex);

    expect(html).toContain('CVE: LOW (3.1)');
    expect(html).toContain('System Impact: CRITICAL (89)');
    expect(html).toContain('CVE: CRITICAL (9.8)');
    expect(html).toContain('System Impact: NONE (7)');
    expect(html).toContain('Actionable (1)');
    expect(html).toContain('Queued (1)');
    expect(html).toContain('Uncalled (1)');
    expect(html).toContain('Dev / Build Only (1)');

    // Expanded details for GHSA-low-unauth-hit
    expect(html).toContain('1.4.0');
    expect(html).toContain('1.4.2');
    expect(html).toContain('Entrypoint Reachable');
    expect(html).toContain('POST /api/transfer');
    expect(html).toContain('No Auth Guard');
    expect(html).toContain('unauthenticated_entrypoint');
    expect(html).toContain('Reached from unauthenticated POST /api/transfer touching stateful handler.');
    expect(html).toContain('Open Incident');

    const targetScopedHtml = renderToStaticMarkup(
      createElement(AdvisoryExplorerPanel, {
        advisories: SAMPLE_ADVISORIES,
        targets: SAMPLE_TARGETS,
        onOpenIncident: NOOP,
        initialTargetId: 'docflow-vault-py',
      }),
    );
    expect(targetScopedHtml).toContain('GHSA-med-queued');
    expect(targetScopedHtml).not.toContain('GHSA-low-unauth-hit');
    expect(targetScopedHtml).toContain('Advisory Explorer (1 / 4)');

    const searchHtml = renderToStaticMarkup(
      createElement(AdvisoryExplorerPanel, {
        advisories: SAMPLE_ADVISORIES,
        targets: SAMPLE_TARGETS,
        onOpenIncident: NOOP,
        initialSearch: 'unauthenticated POST /api/transfer',
      }),
    );
    expect(searchHtml).toContain('GHSA-low-unauth-hit');
    expect(searchHtml).not.toContain('GHSA-crit-dev-only');
  });

  it('renders 1-click CVE lookup, clickable target pills, collapsible raw JSON, and hides demo canary when disabled', () => {
    setAdminRole(true);

    const collapsedHtml = renderToStaticMarkup(
      createElement(AdvisoryImportPage, {
        initialCoverage: SAMPLE_COVERAGE,
        initialHistory: SAMPLE_HISTORY,
        initialTargets: SAMPLE_TARGETS,
        initialAdvisories: SAMPLE_ADVISORIES,
        initialRuntimeStatus: { ...SAMPLE_RUNTIME, demoEnabled: false },
        initialWatchdogConfig: SAMPLE_CONFIG,
        initialSelectedTargetIds: ['finledger-pay'],
        initialLookupAdvisoryId: 'GHSA-jf85-cpcp-j695',
      }),
    );

    expect(collapsedHtml).toContain('OSV &amp; CVE Lookup');
    expect(collapsedHtml).toContain('Threat Pattern Hunting');
    expect(collapsedHtml).toContain('1-Click CVE / GHSA ID Lookup');
    expect(collapsedHtml).toContain('value="GHSA-jf85-cpcp-j695"');
    expect(collapsedHtml).toContain('1 target(s) selected');
    expect(collapsedHtml).toContain('All targets');
    expect(collapsedHtml).toContain('finledger-pay');
    expect(collapsedHtml).toContain('Advanced: Paste Raw OSV JSON');
    expect(collapsedHtml).not.toContain('data-testid="raw-osv-disclosure-form"');
    expect(collapsedHtml).not.toContain('Run slow-fix canary (demo)');

    const expandedRawHtml = renderToStaticMarkup(
      createElement(AdvisoryImportPage, {
        initialTargets: SAMPLE_TARGETS,
        initialRawDisclosureOpen: true,
        initialRuntimeStatus: { ...SAMPLE_RUNTIME, demoEnabled: true },
      }),
    );
    expect(expandedRawHtml).toContain('data-testid="raw-osv-disclosure-form"');
    expect(expandedRawHtml).not.toContain('Run slow-fix canary (demo)');
  });

  it('hides demo canary unless demoEnabled===true, renders AI triage rationale, and gates Re-triage by org_admin', () => {
    const clusters: AnomalyClusterDto[] = [
      {
        id: 'cl-1',
        orgId: 'org-1',
        targetId: 'finledger-pay',
        clusterKey: 'race-1',
        kind: 'concurrency_race_burst',
        path: '/api/transfer',
        status: 'incident_opened',
        eventCount: 12,
        triageLabel: 'likely_attack',
        lastTriagedAt: '2026-11-28T15:00:00.000Z',
        incidentId: 'inc-race-1',
        firstSeenAt: '2026-11-28T14:55:00.000Z',
        lastSeenAt: '2026-11-28T15:00:00.000Z',
        evidence: { raceBurstCount: 8, unprotectedWriteInGraph: true },
        triage: {
          cweId: 'CWE-362',
          rationale: 'Eight concurrent POST /api/transfer requests raced an unprotected balance check.',
        },
      },
      {
        id: 'cl-2',
        orgId: 'org-1',
        targetId: 'finledger-pay',
        clusterKey: 'drift-2',
        kind: 'schema_payload_drift',
        path: '/api/profile',
        status: 'triaged',
        eventCount: 4,
        triageLabel: 'suspicious',
        lastTriagedAt: '2026-11-28T15:02:00.000Z',
        incidentId: null,
        firstSeenAt: '2026-11-28T15:01:00.000Z',
        lastSeenAt: '2026-11-28T15:02:00.000Z',
        evidence: { driftFields: ['role'] },
        triage: {
          summary: 'Extra privilege field "role" sent on profile update.',
        },
      },
    ];

    setAdminRole(false);
    const nonAdminHtml = renderToStaticMarkup(
      createElement(GatewayMonitorPanel, {
        onOpenIncident: NOOP,
        demoEnabled: false,
        initialTargets: SAMPLE_TARGETS,
        initialTargetId: 'finledger-pay',
        initialAnomalies: clusters,
      }),
    );

    expect(nonAdminHtml).not.toContain('Run slow-fix canary (demo)');
    expect(nonAdminHtml).toContain(
      'Eight concurrent POST /api/transfer requests raced an unprotected balance check.',
    );
    expect(nonAdminHtml).toContain('Extra privilege field &quot;role&quot; sent on profile update.');
    expect(nonAdminHtml).toContain('CWE-362');
    expect(nonAdminHtml).toContain('Re-triage');
    expect(nonAdminHtml).toContain('title="org_admin required"');

    setAdminRole(true);
    const demoAdminHtml = renderToStaticMarkup(
      createElement(GatewayMonitorPanel, {
        onOpenIncident: NOOP,
        demoEnabled: true,
        initialTargets: SAMPLE_TARGETS,
        initialTargetId: 'finledger-pay',
        initialAnomalies: clusters,
      }),
    );
    expect(demoAdminHtml).not.toContain('Run slow-fix canary (demo)');
    expect(demoAdminHtml).toContain('title="Re-run AI triage on this anomaly cluster"');
  });

  it('renders AuditRunPanel selector across multiple recent audit runs', () => {
    const runs: AuditRunDto[] = [
      {
        id: 'audit-latest',
        targetId: 'finledger-pay',
        auditScope: 'full_service',
        baseRef: null,
        headCommit: 'abcdef123456',
        status: 'completed',
        hypotheses: [],
        incidentIds: [],
        error: null,
        startedAt: '2026-11-28T15:10:00.000Z',
        completedAt: '2026-11-28T15:12:00.000Z',
        modelId: 'claude-sonnet',
        inputTokens: 1200,
        outputTokens: 300,
        estimatedUsd: 0.01,
      },
      {
        id: 'audit-older',
        targetId: 'docflow-vault-py',
        auditScope: 'diff_scoped',
        baseRef: 'main',
        headCommit: '1234567890ab',
        status: 'completed',
        hypotheses: [
          {
            id: 'hyp-1',
            origin: 'recon',
            title: 'Zip-Slip path traversal on archive upload',
            cweId: 'CWE-22',
            severity: 'CRITICAL',
            attackVector: 'Unsanitized tar/zip member extraction',
            affectedFiles: ['app/routes/upload.py'],
            entrypoints: [],
          },
        ],
        incidentIds: ['inc-zip-1'],
        error: null,
        startedAt: '2026-11-28T14:00:00.000Z',
        completedAt: '2026-11-28T14:05:00.000Z',
        modelId: 'claude-sonnet',
        inputTokens: 900,
        outputTokens: 200,
        estimatedUsd: 0.007,
      },
    ];

    const html = renderToStaticMarkup(
      createElement(AuditRunPanel, {
        auditRunId: null,
        onOpenIncident: NOOP,
        onViewAuditIncidents: NOOP,
        initialRuns: runs,
        initialSelectedRunId: 'audit-older',
      }),
    );

    expect(html).toContain('aria-label="Select code audit run"');
    expect(html).toContain('finledger-pay · full_service');
    expect(html).toContain('docflow-vault-py · diff_scoped');
    expect(html).toContain('Zip-Slip path traversal on archive upload');
    expect(html).toContain('app/routes/upload.py');
    expect(incidentsApi.lookupAdvisory).toBeTypeOf('function');
  });
});
