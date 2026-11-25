import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { incidentDetailSchema, type IncidentDetail } from '@contracts/index';
import { ImpactBlock } from './ImpactBlock';
import { deriveIncidentGraphIntent } from './impactGraphIntent';

vi.mock('@/store/useWorkforceStore', () => ({
  useWorkforceStore: (select: (state: { openKnowledgeGraph: () => void }) => unknown) =>
    select({ openKnowledgeGraph: () => undefined }),
}));

function makeIncidentDetail(overrides: {
  source?: 'cve' | 'audit' | 'runtime';
  hasDigest?: boolean;
  symbolsVerified?: boolean;
  affectedFiles?: string[];
}): IncidentDetail {
  const source = overrides.source ?? 'cve';
  return incidentDetailSchema.parse({
    incident: {
      id: 'inc-42',
      orgId: 'org-1',
      source,
      targetId: 'finledger-pay',
      advisoryId: overrides.hasDigest ? 'GHSA-1234' : null,
      assignmentId: 'asgn-1',
      sessionId: 'sess-1',
      accountableHumanId: 'usr-1',
      status: 'contained_remediating',
      severity: 'HIGH',
      title: 'Test Incident',
      containmentMode: 'active',
      findingsCount: 1,
      openedAt: '2026-11-25T10:00:00.000Z',
      updatedAt: '2026-11-25T10:05:00.000Z',
      closedAt: null,
    },
    cveBlock: {
      digest: overrides.hasDigest
        ? {
            advisoryId: 'GHSA-1234',
            aliases: ['CVE-2026-0001'],
            ecosystem: 'npm',
            package: 'lodash',
            affectedRanges: ['<4.17.21'],
            fixedVersions: ['4.17.21'],
            vulnerableSymbols: ['defaultsDeep'],
            symbolsVerified: overrides.symbolsVerified ?? true,
            vulnClass: 'prototype_pollution',
            severity: 'HIGH',
            publishedAt: '2026-11-25T00:00:00.000Z',
            summary: 'Prototype pollution in lodash',
          }
        : null,
      containment: { mode: 'active', note: null, expiresAt: null },
    },
    impactBlock: {
      exposure: null,
      hypothesis: overrides.affectedFiles
        ? {
            id: 'hyp-1',
            origin: 'recon',
            title: 'Missing authorization on transfer route',
            cweId: 'CWE-862',
            severity: 'HIGH',
            attackVector: 'POST /transfer without tenant check',
            affectedFiles: overrides.affectedFiles,
            entrypoints: [],
          }
        : null,
      huntSummary: { status: 'not_run', matchCount: 0, firstSeenAt: null, lastSeenAt: null },
      tt77SeverityRef: 'HIGH',
    },
    evidenceBlock: {
      oracles: [],
      exploitSummaries: [],
      reachablePaths: [],
    },
    remediationBlock: {
      findings: [],
    },
  });
}

describe('ImpactBlock — smart deep-link to Knowledge Graph', () => {
  it('uses cve_reachability lens with package and verified symbol when digest package exists', () => {
    const detail = makeIncidentDetail({ source: 'cve', hasDigest: true, symbolsVerified: true });
    expect(deriveIncidentGraphIntent(detail)).toEqual({
      level: 'service',
      targetId: 'finledger-pay',
      lens: 'cve_reachability',
      incidentId: 'inc-42',
      cvePackage: 'lodash',
      cveSymbol: 'defaultsDeep',
    });
  });

  it('uses attack_surface lens with incidentId when hypothesis affectedFiles exist on audit incident', () => {
    const detail = makeIncidentDetail({
      source: 'audit',
      hasDigest: false,
      affectedFiles: ['src/routes/transfer.ts'],
    });
    expect(deriveIncidentGraphIntent(detail)).toEqual({
      level: 'service',
      targetId: 'finledger-pay',
      lens: 'attack_surface',
      incidentId: 'inc-42',
    });
  });

  it('uses attack_surface lens with incidentId on runtime incidents without a CVE package', () => {
    const detail = makeIncidentDetail({
      source: 'runtime',
      hasDigest: false,
    });
    expect(deriveIncidentGraphIntent(detail)).toEqual({
      level: 'service',
      targetId: 'finledger-pay',
      lens: 'attack_surface',
      incidentId: 'inc-42',
    });
  });

  it('renders Inspect Graph action button cleanly', () => {
    const detail = makeIncidentDetail({ source: 'audit', affectedFiles: ['src/routes/transfer.ts'] });
    const html = renderToStaticMarkup(createElement(ImpactBlock, { detail }));
    expect(html).toContain('Inspect Graph');
    expect(html).toContain('finledger-pay');
  });
});
