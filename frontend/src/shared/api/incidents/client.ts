import { z } from 'zod';
import { incidentDetailSchema, type AdvisorySeverity, type CostRecord, type IncidentDetail, type IncidentSource, type IncidentStatus, type IncidentSummary, type TrustReport } from '@contracts/index';
import { streamEvents } from './stream';
import { httpClient } from '@/shared/auth/authClient';
import { rawIncidentRecordSchema, toIncidentSummary, listIncidentsResponseSchema, rawIncidentDetailResponseSchema } from './recordSchemas';
import type { AdvisoryRecordSummary } from './advisorySchemas';
import { importAdvisoryResponseSchema, listAdvisoriesResponseSchema, incidentCostResponseSchema } from './responseSchemas';
import type { ImportAdvisoryResponse, IncidentCostResponse, IncidentListFilter } from './responseSchemas';

export const incidentsApi = {
  async list(filter?: IncidentListFilter): Promise<IncidentSummary[]> {
    const params = new URLSearchParams();
    if (filter?.status) params.set('status', filter.status);
    if (filter?.source) params.set('source', filter.source);
    if (filter?.targetId?.trim()) params.set('targetId', filter.targetId.trim());
    const qs = params.toString();
    const raw = await httpClient.get<unknown>(`/security/incidents${qs ? `?${qs}` : ''}`);
    const parsed = listIncidentsResponseSchema.parse(raw);
    return parsed.incidents.map(toIncidentSummary);
  },

  async get(id: string): Promise<IncidentDetail> {
    const raw = await httpClient.get<unknown>(`/security/incidents/${encodeURIComponent(id)}`);
    const parsed = rawIncidentDetailResponseSchema.parse(raw);
    const summary = toIncidentSummary(parsed.incident);

    if (parsed.cveBlock && parsed.impactBlock && parsed.evidenceBlock && parsed.remediationBlock) {
      return incidentDetailSchema.parse({
        incident: summary,
        campaignCandidate: parsed.incident.detail?.campaignCandidate,
        cveBlock: parsed.cveBlock,
        impactBlock: parsed.impactBlock,
        evidenceBlock: parsed.evidenceBlock,
        remediationBlock: parsed.remediationBlock,
      });
    }

    return incidentDetailSchema.parse({
      incident: summary,
      campaignCandidate: parsed.incident.detail?.campaignCandidate,
      cveBlock: {
        digest: null,
        containment: { mode: summary.containmentMode, note: null, expiresAt: null },
      },
      impactBlock: {
        exposure: null,
        huntSummary: { status: 'not_run', matchCount: 0, firstSeenAt: null, lastSeenAt: null },
        tt77SeverityRef: summary.severity,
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
  },

  async importAdvisory(advisory: unknown, targetIds?: string[]): Promise<ImportAdvisoryResponse> {
    const body = targetIds && targetIds.length > 0 ? { advisory, targetIds } : { advisory };
    const raw = await httpClient.post<unknown>('/security/advisories', body);
    return importAdvisoryResponseSchema.parse(raw);
  },

  async lookupAdvisory(advisoryId: string, targetIds?: string[]): Promise<ImportAdvisoryResponse> {
    const trimmed = advisoryId.trim();
    const body =
      targetIds && targetIds.length > 0
        ? { advisoryId: trimmed, targetIds }
        : { advisoryId: trimmed };
    const raw = await httpClient.post<unknown>('/security/advisories/lookup', body);
    return importAdvisoryResponseSchema.parse(raw);
  },

  async listAdvisories(): Promise<AdvisoryRecordSummary[]> {
    const raw = await httpClient.get<unknown>('/security/advisories');
    return listAdvisoriesResponseSchema.parse(raw).advisories;
  },

  async close(id: string, reason: string): Promise<IncidentSummary> {
    const raw = await httpClient.post<unknown>(
      `/security/incidents/${encodeURIComponent(id)}/close`,
      { reason },
    );
    const parsed = z.object({ incident: rawIncidentRecordSchema }).parse(raw);
    return toIncidentSummary(parsed.incident);
  },

  async rerun(id: string): Promise<{ incidentId: string; enqueued: boolean }> {
    const raw = await httpClient.post<unknown>(
      `/security/incidents/${encodeURIComponent(id)}/rerun`,
      {},
    );
    return z.object({ incidentId: z.string(), enqueued: z.boolean() }).parse(raw);
  },

  /** Retries only the publish stage (Draft PR or approval request) for the incident's verified findings. */
  async publish(id: string): Promise<{ attempted: number; failures: { findingId: string; reason: string }[] }> {
    const raw = await httpClient.post<unknown>(
      `/security/incidents/${encodeURIComponent(id)}/publish`,
      {},
    );
    return z
      .object({
        attempted: z.number().int().nonnegative(),
        failures: z.array(z.object({ findingId: z.string(), reason: z.string() })),
      })
      .parse(raw);
  },

  /** Org admin: re-reads a registered target's manifest from disk (githubRepo, baseBranch, …). */
  async resyncTarget(targetId: string): Promise<{ githubRepo: string | null; baseBranch: string }> {
    const raw = await httpClient.post<unknown>(
      `/security/targets/${encodeURIComponent(targetId)}/resync`,
      {},
    );
    return z
      .object({ target: z.object({ githubRepo: z.string().nullable(), baseBranch: z.string() }) })
      .parse(raw).target;
  },

  async getCost(id: string): Promise<IncidentCostResponse> {
    const raw = await httpClient.get<unknown>(
      `/security/incidents/${encodeURIComponent(id)}/cost`,
    );
    return incidentCostResponseSchema.parse(raw);
  },

  streamEvents,
};

export type {
  AdvisorySeverity,
  CostRecord,
  IncidentDetail,
  IncidentSource,
  IncidentStatus,
  IncidentSummary,
  TrustReport,
};
