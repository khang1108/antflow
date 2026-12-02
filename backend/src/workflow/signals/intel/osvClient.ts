import { z } from 'zod';
import { boundedFetch, EgressError, type FetchFn } from '../../../core/http/boundedFetch';
import type { AdvisoryEcosystem } from '../../../contracts/incident';

export const OSV_API_HOST = 'api.osv.dev';
const OSV_BASE = `https://${OSV_API_HOST}/v1`;
/** OSV accepts up to 1000 queries per batch. */
export const OSV_BATCH_LIMIT = 1000;
const QUERYBATCH_MAX_BYTES = 4 * 1024 * 1024;
const VULN_MAX_BYTES = 1024 * 1024;
const DEFAULT_TIMEOUT_MS = 15_000;

const OSV_ECOSYSTEM: Record<AdvisoryEcosystem, string> = {
  npm: 'npm',
  pypi: 'PyPI',
  maven: 'Maven',
  packagist: 'Packagist',
};

export interface LockedPackage {
  ecosystem: AdvisoryEcosystem;
  name: string;
  version: string;
}

export interface OsvHit {
  vulnId: string;
  modified: string | null;
  /** Indexes into the queried package list that this vulnerability matched. */
  packageIndexes: number[];
}

const querybatchResponseSchema = z.object({
  results: z
    .array(
      z.object({
        vulns: z
          .array(z.object({ id: z.string().min(1).max(200), modified: z.string().max(100).optional() }))
          .max(2000)
          .optional(),
      }),
    )
    .max(OSV_BATCH_LIMIT),
});

const vulnIdSchema = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/);

export interface OsvClientOptions {
  fetchFn?: FetchFn;
  timeoutMs?: number;
}

/** Read-only OSV client: only `api.osv.dev`, only HTTPS, bounded in time and bytes. */
export function createOsvClient(options: OsvClientOptions = {}) {
  const policy = (maxResponseBytes: number) => ({
    allowedHosts: [OSV_API_HOST],
    timeoutMs: options.timeoutMs ?? DEFAULT_TIMEOUT_MS,
    maxResponseBytes,
    fetchFn: options.fetchFn,
  });

  function parseJson(text: string, what: string): unknown {
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new EgressError(`OSV ${what} response is not JSON`);
    }
  }

  return {
    /** Exact-version queries; returns each matching vulnerability once with the packages it hit. */
    async queryBatch(packages: readonly LockedPackage[]): Promise<OsvHit[]> {
      const hits = new Map<string, OsvHit>();
      for (let offset = 0; offset < packages.length; offset += OSV_BATCH_LIMIT) {
        const chunk = packages.slice(offset, offset + OSV_BATCH_LIMIT);
        const res = await boundedFetch(
          `${OSV_BASE}/querybatch`,
          {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({
              queries: chunk.map((p) => ({ package: { ecosystem: OSV_ECOSYSTEM[p.ecosystem], name: p.name }, version: p.version })),
            }),
          },
          policy(QUERYBATCH_MAX_BYTES),
        );
        if (!res.ok) throw new EgressError(`OSV querybatch failed (${res.status})`);
        const parsed = querybatchResponseSchema.safeParse(parseJson(res.text, 'querybatch'));
        if (!parsed.success || parsed.data.results.length !== chunk.length) {
          throw new EgressError('OSV querybatch response has an unexpected shape');
        }
        parsed.data.results.forEach((result, index) => {
          for (const vuln of result.vulns ?? []) {
            const hit = hits.get(vuln.id) ?? { vulnId: vuln.id, modified: vuln.modified ?? null, packageIndexes: [] };
            hit.packageIndexes.push(offset + index);
            hits.set(vuln.id, hit);
          }
        });
      }
      return [...hits.values()];
    },

    /** The full OSV record (raw JSON, parsed later by parseOsvAdvisory like a manual import). */
    async getVuln(vulnId: string): Promise<unknown> {
      const id = vulnIdSchema.parse(vulnId);
      const res = await boundedFetch(
        `${OSV_BASE}/vulns/${encodeURIComponent(id)}`,
        { method: 'GET', headers: { accept: 'application/json' } },
        policy(VULN_MAX_BYTES),
      );
      if (!res.ok) throw new EgressError(`OSV vuln lookup failed (${res.status})`);
      return parseJson(res.text, 'vuln');
    },
  };
}

export type OsvClient = ReturnType<typeof createOsvClient>;
