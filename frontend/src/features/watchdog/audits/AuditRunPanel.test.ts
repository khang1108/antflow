

import {
  incidentsApi
} from '@/shared/api/incidentsApi';


import type {
  AuditRunDto
} from '@/shared/api/securityApi';


import type { AuthSession } from '@contracts/index';

import { createElement } from 'react';

import { renderToStaticMarkup } from 'react-dom/server';

import { afterEach, describe, expect, it, vi } from 'vitest';



import { AuditRunPanel } from '@/features/watchdog/AuditRunPanel';



const NOOP = () => undefined;

const mockWorkforceState = vi.hoisted(() => ({
  authSession: null as AuthSession | null,
  security: { targets: [], skillPacks: [] },
  setSecurityTargets: () => undefined,
  setRoute: () => undefined,
  showToast: () => undefined,
}));

vi.mock('@/store/useAppStore', () => ({
  useAppStore: (selector?: (state: typeof mockWorkforceState) => unknown) =>
    selector ? selector(mockWorkforceState) : mockWorkforceState,
}));



describe('Watchdog / Signal Sources UI Components', () => {
  afterEach(() => {
    mockWorkforceState.authSession = null;
    vi.restoreAllMocks();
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
