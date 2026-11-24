import { z } from 'zod';
import {
  advisorySeveritySchema,
  benchRunSchema,
  costRecordSchema,
  incidentDetailSchema,
  incidentSourceSchema,
  incidentStatusSchema,
  incidentSummarySchema,
  type AdvisorySeverity,
  type BenchRun,
  type CostRecord,
  type IncidentDetail,
  type IncidentSource,
  type IncidentStatus,
  type IncidentSummary,
  type TrustReport,
} from '@contracts/index';
import { apiConfig } from '@/shared/config/apiConfig';
import { getStoredBrowserToken, httpClient } from '@/shared/auth/authClient';
import { securitySseEventTypeSchema } from './securityApi';

const rawIncidentRecordSchema = z
  .object({
    id: z.string().min(1),
    orgId: z.string().min(1),
    source: incidentSourceSchema,
    targetId: z.string().min(1),
    advisoryId: z.string().nullable(),
    assignmentId: z.string().min(1),
    sessionId: z.string().min(1),
    accountableHumanId: z.string().min(1),
    status: incidentStatusSchema,
    severity: advisorySeveritySchema.nullable(),
    title: z.string().optional(),
    containmentMode: z.enum(['none', 'active', 'lifted', 'expired']).optional(),
    findingsCount: z.number().int().nonnegative().optional(),
    openedAt: z.string().optional(),
    createdAt: z.string().optional(),
    updatedAt: z.string(),
    closedAt: z.string().nullable(),
  })
  .passthrough();

function toIncidentSummary(raw: z.infer<typeof rawIncidentRecordSchema>): IncidentSummary {
  const openedAt = raw.openedAt ?? raw.createdAt ?? raw.updatedAt;
  return incidentSummarySchema.parse({
    id: raw.id,
    orgId: raw.orgId,
    source: raw.source,
    targetId: raw.targetId,
    advisoryId: raw.advisoryId,
    assignmentId: raw.assignmentId,
    sessionId: raw.sessionId,
    accountableHumanId: raw.accountableHumanId,
    status: raw.status,
    severity: raw.severity,
    title: raw.title ?? `${raw.advisoryId ?? raw.source.toUpperCase()} on ${raw.targetId}`,
    containmentMode: raw.containmentMode ?? 'none',
    findingsCount: raw.findingsCount ?? 0,
    openedAt,
    updatedAt: raw.updatedAt,
    closedAt: raw.closedAt,
  });
}

const listIncidentsResponseSchema = z.object({
  incidents: z.array(rawIncidentRecordSchema),
});

const rawIncidentDetailResponseSchema = z
  .object({
    incident: rawIncidentRecordSchema,
    findings: z.array(z.unknown()).optional(),
    artifacts: z.array(z.unknown()).optional(),
    cveBlock: z.unknown().optional(),
    impactBlock: z.unknown().optional(),
    evidenceBlock: z.unknown().optional(),
    remediationBlock: z.unknown().optional(),
  })
  .passthrough();

const targetImportOutcomeSchema = z.discriminatedUnion('outcome', [
  z.object({ targetId: z.string(), outcome: z.literal('not_affected'), reason: z.string() }),
  z.object({
    targetId: z.string(),
    outcome: z.literal('incident_opened'),
    incidentId: z.string(),
    resolvedVersion: z.string(),
  }),
  z.object({
    targetId: z.string(),
    outcome: z.literal('already_open'),
    incidentId: z.string(),
  }),
  z.object({ targetId: z.string(), outcome: z.literal('error'), reason: z.string() }),
]);

export type TargetImportOutcome = z.infer<typeof targetImportOutcomeSchema>;

export const advisoryRecordSummarySchema = z.object({
  id: z.string(),
  advisoryId: z.string(),
  ecosystem: z.enum(['npm', 'pypi', 'maven', 'packagist']),
  packageName: z.string(),
  severity: advisorySeveritySchema,
  receivedAt: z.string(),
});
export type AdvisoryRecordSummary = z.infer<typeof advisoryRecordSummarySchema>;

const importAdvisoryResponseSchema = z.object({
  advisory: advisoryRecordSummarySchema,
  createdNew: z.boolean(),
  results: z.array(targetImportOutcomeSchema),
});
export type ImportAdvisoryResponse = z.infer<typeof importAdvisoryResponseSchema>;

const listAdvisoriesResponseSchema = z.object({
  advisories: z.array(advisoryRecordSummarySchema),
});

export const incidentStreamEventSchema = z.object({
  sequenceNumber: z.number().int().nonnegative(),
  eventType: securitySseEventTypeSchema.or(z.string().min(1)),
  payload: z.record(z.string(), z.unknown()).optional(),
  occurredAt: z.string().optional(),
  createdAt: z.string().optional(),
});
export type IncidentStreamEvent = z.infer<typeof incidentStreamEventSchema>;

const costTotalsSchema = z.object({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  estimatedUsd: z.number().nonnegative(),
  sandboxRuns: z.number().int().nonnegative(),
  sandboxMs: z.number().int().nonnegative(),
});

const roleCostBreakdownSchema = costTotalsSchema.extend({
  role: z.string().min(1),
});

const incidentCostResponseSchema = z.object({
  incidentId: z.string(),
  totals: costTotalsSchema,
  byRole: z.array(roleCostBreakdownSchema),
  records: z.array(costRecordSchema),
});
export type IncidentCostResponse = z.infer<typeof incidentCostResponseSchema>;

const latestBenchResponseSchema = z.object({
  run: benchRunSchema.nullable(),
  unexpectedCatchPatchIds: z.array(z.string()),
  running: z.array(z.object({ runId: z.string(), targetId: z.string() })),
  lastFailure: z
    .object({
      runId: z.string(),
      targetId: z.string(),
      failedAt: z.string(),
      reason: z.string(),
    })
    .nullable(),
});
export type LatestBenchResponse = z.infer<typeof latestBenchResponseSchema>;

const runBenchResponseSchema = z.object({
  runId: z.string(),
  targetId: z.string(),
  status: z.string(),
});
export type RunBenchResponse = z.infer<typeof runBenchResponseSchema>;

export interface IncidentListFilter {
  status?: IncidentStatus;
  source?: IncidentSource;
  targetId?: string;
}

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
        cveBlock: parsed.cveBlock,
        impactBlock: parsed.impactBlock,
        evidenceBlock: parsed.evidenceBlock,
        remediationBlock: parsed.remediationBlock,
      });
    }

    return incidentDetailSchema.parse({
      incident: summary,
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

  async latestBench(targetId?: string): Promise<LatestBenchResponse> {
    const suffix = targetId ? `?targetId=${encodeURIComponent(targetId)}` : '';
    const raw = await httpClient.get<unknown>(`/security/bench/bad-patches/latest${suffix}`);
    return latestBenchResponseSchema.parse(raw);
  },

  async runBench(targetId: string): Promise<RunBenchResponse> {
    const raw = await httpClient.post<unknown>('/security/bench/bad-patches/run', { targetId });
    return runBenchResponseSchema.parse(raw);
  },

  streamEvents(
    id: string,
    cursor: number,
    onEvent: (event: IncidentStreamEvent) => void,
    onError?: (err: Error) => void,
  ): () => void {
    const controller = new AbortController();
    const baseUrl = apiConfig.baseUrl.replace(/\/+$/, '');
    const token = getStoredBrowserToken();
    const url = `${baseUrl}/security/incidents/${encodeURIComponent(id)}/events?cursor=${cursor}`;

    void (async () => {
      try {
        const response = await fetch(url, {
          headers: {
            Accept: 'text/event-stream',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          signal: controller.signal,
        });
        if (!response.ok || !response.body) {
          throw new Error(`Incident SSE failed (${response.status})`);
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        while (!controller.signal.aborted) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';
          for (const frame of frames) {
            const dataLine = frame
              .split('\n')
              .find((line) => line.startsWith('data:'));
            if (!dataLine) continue;
            const jsonText = dataLine.slice(5).trim();
            if (!jsonText) continue;
            try {
              const parsed = incidentStreamEventSchema.parse(JSON.parse(jsonText));
              onEvent(parsed);
            } catch {
              // Ignore malformed SSE frames
            }
          }
        }
      } catch (err) {
        if (!controller.signal.aborted && onError) {
          onError(err instanceof Error ? err : new Error(String(err)));
        }
      }
    })();

    return () => controller.abort();
  },
};

export type {
  AdvisorySeverity,
  BenchRun,
  CostRecord,
  IncidentDetail,
  IncidentSource,
  IncidentStatus,
  IncidentSummary,
  TrustReport,
};
