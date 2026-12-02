import { afterEach, describe, expect, it, vi } from 'vitest';
import { httpClient } from '@/shared/auth/authClient';
import { incidentsApi } from './incidentsApi';
import { extractAnomalyTriageRationale, shieldApi } from './shieldApi';

describe('Contextual Watchdog v2 REST Contracts', () => {
afterEach(() => {
    vi.restoreAllMocks();
  });

it('parses legacy & enriched advisories and executes 1-click advisory lookup', async () => {
    const getSpy = vi.spyOn(httpClient, 'get').mockResolvedValueOnce({
      advisories: [
        {
          id: 'adv-legacy',
          advisoryId: 'GHSA-old-1111',
          ecosystem: 'npm',
          packageName: 'minimist',
          severity: 'HIGH',
          receivedAt: '2026-11-28T10:00:00.000Z',
        },
        {
          id: 'adv-enriched',
          advisoryId: 'GHSA-jf85-cpcp-j695',
          ecosystem: 'npm',
          packageName: 'lodash',
          severity: 'CRITICAL',
          receivedAt: '2026-11-28T12:00:00.000Z',
          summary: 'Prototype Pollution in lodash',
          fixedVersions: ['4.17.12'],
          cvss: 9.8,
          maxSystemImpactLevel: 'CRITICAL',
          maxSystemImpactScore: 89,
          assessments: [
            {
              targetId: 'finledger-pay',
              packageName: 'lodash',
              resolvedVersion: '4.17.11',
              dependencyScope: 'prod',
              reachabilityTier: 'entrypoint_reachable',
              systemImpactLevel: 'CRITICAL',
              systemImpactScore: 89,
              disposition: 'incident_opened',
              incidentId: 'inc-99',
              matchedEntrypoints: ['POST /api/transfer'],
              hasAuthGuard: false,
              structuralSignals: ['unauthenticated_entrypoint', 'state_mutation_or_contention'],
              rationale: 'Unauthenticated route POST /api/transfer reaches lodash.',
            },
          ],
        },
      ],
    });

    const list = await incidentsApi.listAdvisories();
    expect(getSpy).toHaveBeenCalledWith('/security/advisories');
    expect(list).toHaveLength(2);
    expect(list[0]?.assessments).toBeUndefined();
    expect(list[1]?.maxSystemImpactScore).toBe(89);
    expect(list[1]?.assessments?.[0]?.incidentId).toBe('inc-99');

    const postSpy = vi.spyOn(httpClient, 'post').mockResolvedValueOnce({
      advisory: list[1],
      createdNew: false,
      results: [
        {
          targetId: 'finledger-pay',
          outcome: 'campaign_started',
          resolvedVersion: '4.17.11',
        },
      ],
    });
    const lookup = await incidentsApi.lookupAdvisory('GHSA-jf85-cpcp-j695', ['finledger-pay']);
    expect(postSpy).toHaveBeenCalledWith('/security/advisories/lookup', {
      advisoryId: 'GHSA-jf85-cpcp-j695',
      targetIds: ['finledger-pay'],
    });
    expect(lookup.results[0]?.outcome).toBe('campaign_started');
  });

it('calls retriageAnomaly and extracts triage rationale safely', async () => {
    const postSpy = vi.spyOn(httpClient, 'post').mockResolvedValueOnce({
      outcome: 'triaged',
      incidentId: null,
      cluster: {
        id: 'cl-1',
        orgId: 'org-1',
        targetId: 'finledger-pay',
        clusterKey: 'key-1',
        kind: 'concurrency_race_burst',
        path: '/api/transfer',
        status: 'triaged',
        eventCount: 14,
        triageLabel: 'suspicious',
        lastTriagedAt: '2026-11-28T15:00:00.000Z',
        incidentId: null,
        firstSeenAt: '2026-11-28T14:55:00.000Z',
        lastSeenAt: '2026-11-28T15:00:00.000Z',
        evidence: { raceBurstCount: 8 },
        triage: { rationale: 'Concurrent write burst observed across 8 requests.' },
      },
    });

    const res = await shieldApi.retriageAnomaly('cl-1');
    expect(postSpy).toHaveBeenCalledWith('/security/monitoring/anomalies/cl-1/retriage', {});
    expect(res.outcome).toBe('triaged');
    expect(extractAnomalyTriageRationale(res.cluster.triage)).toBe(
      'Concurrent write burst observed across 8 requests.',
    );
    expect(extractAnomalyTriageRationale({ summary: 'Fallback summary text' })).toBe(
      'Fallback summary text',
    );
    expect(extractAnomalyTriageRationale(null)).toBeNull();
  });
});
